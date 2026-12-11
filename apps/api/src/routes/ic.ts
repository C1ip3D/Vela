import { Hono } from "hono";
import { mintCustomTokenForIcIdentity } from "@vela/auth";
import { fetchPersonInfo, verifyIcDistrictHost, icBaseUrlHost } from "@vela/ic-client";

export const ic = new Hono();

/**
 * POST /api/ic/mint-token
 *
 * apps/mobile establishes its IC session directly against IC's own login
 * page in an on-device WebView — this backend never observes that login.
 * So before minting anything, this route re-verifies the session mobile
 * hands it by making a real call to the district's IC server
 * (fetchPersonInfo): forged or expired cookies simply fail that call rather
 * than getting a token minted off a bare client-side claim.
 *
 * Body: { cookies, baseUrl, appName, districtName, stateCode }
 * - districtName/stateCode: required to verify a baseUrl on a custom (non
 *   *.infinitecampus.org) domain against IC's own district-search API.
 */
ic.post("/mint-token", async (c) => {
  let body: {
    cookies?: string;
    baseUrl?: string;
    appName?: string;
    districtName?: string;
    stateCode?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  const { cookies, baseUrl, appName, districtName, stateCode } = body;
  if (!cookies || !baseUrl) {
    return c.json({ error: "cookies and baseUrl are required" }, 400);
  }

  const host = icBaseUrlHost(baseUrl);
  if (!host) return c.json({ error: "Invalid baseUrl" }, 400);
  // Without this, a caller could point fetchPersonInfo at an arbitrary
  // server and get a Firebase custom token minted for a response that was
  // never actually verified against real IC infrastructure.
  if (!(await verifyIcDistrictHost(host, districtName, stateCode))) {
    return c.json({ error: "baseUrl is not a recognized Infinite Campus district." }, 400);
  }

  const person = await fetchPersonInfo({ cookies, baseUrl, appName: appName ?? "" });
  if (!person) {
    return c.json({ error: "Could not verify your Infinite Campus session." }, 401);
  }

  const hostname = host;
  const lookupEmail = `${person.personId}@${hostname}.ic.vela.app`;

  try {
    const minted = await mintCustomTokenForIcIdentity({
      lookupEmail,
      displayName: person.displayName,
    });

    return c.json({
      firebaseCustomToken: minted.customToken,
      personId: person.personId,
      displayName: person.displayName,
    });
  } catch (err) {
    console.error("[IC Mint Token] Firebase custom token mint failed:", err);
    return c.json(
      { error: "Verified your Infinite Campus session, but could not complete Tassel sign-in. Please try again." },
      500
    );
  }
});
