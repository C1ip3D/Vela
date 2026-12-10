const personInfo = jest.fn();
const findUnique = jest.fn();

jest.mock("@vela/auth", () => ({
  verifyAuthHeader: async () => ({ uid: "firebase-uid", email: "a@b.c", displayName: "A" }),
  extractUid: async () => "firebase-uid",
  mintCustomTokenForIcIdentity: jest.fn(),
}));
jest.mock("@vela/domain", () => ({ defaultsForHostname: jest.fn(), getLocalParts: jest.fn() }));
jest.mock("@vela/ic-client", () => ({
  fetchCourses: jest.fn(),
  fetchSchedule: jest.fn(),
  fetchPersonInfo: (...a: unknown[]) => personInfo(...a),
  verifyIcDistrictHost: async () => true,
  icBaseUrlHost: (u: string) => new URL(u).hostname,
}));
jest.mock("@vela/db", () => ({ prisma: { user: { findUnique: (...a: unknown[]) => findUnique(...a), findFirst: jest.fn() } } }));
jest.mock("../src/lib/syncIC", () => ({
  syncICCoursesToDB: jest.fn(),
  getCachedCourses: async () => null,
  districtHostnameFromBaseUrl: (u: string) => new URL(u).hostname,
}));

import { ic } from "../src/routes/ic";

const post = () =>
  ic.request("/courses", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer t" },
    body: JSON.stringify({ authToken: "c=1", baseUrl: "https://d.infinitecampus.org/campus" }),
  });

describe("POST /api/ic/courses account binding", () => {
  beforeEach(() => jest.clearAllMocks());

  it("rejects an IC session that belongs to a different student than the account", async () => {
    personInfo.mockResolvedValue({ personId: "2", displayName: "Other" });
    findUnique.mockResolvedValue({ icPersonId: "1", district: { hostname: "d.infinitecampus.org" } });
    expect((await post()).status).toBe(403);
  });

  it("rejects the same student on a different district", async () => {
    personInfo.mockResolvedValue({ personId: "1", displayName: "Me" });
    findUnique.mockResolvedValue({ icPersonId: "1", district: { hostname: "other.infinitecampus.org" } });
    expect((await post()).status).toBe(403);
  });
});
