import { prisma } from "@vela/db";
import { calculateGpa, percentageToLetter, letterToGpaPoints } from "@vela/domain";

export interface SyncableAssignment {
  key: string;
  name: string;
  score: number | null;
  maxScore: number | null;
  dueDate?: string;
}

export interface SyncableCourse {
  id: string;
  name: string;
  courseCode: string;
  term: string;
  courseType: string;
  currentGrade: number | null;
  letterGrade: string | null;
  missingCount: number;
  teacher?: string | null;
  period?: string | null;
  assignments?: SyncableAssignment[];
}

/**
 * Derives a stable district hostname from an IC base URL, e.g.
 * "https://dublinusd.infinitecampus.org/campus" -> "dublinusd.infinitecampus.org".
 */
export function districtHostnameFromBaseUrl(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname;
  } catch {
    return baseUrl.replace(/^https?:\/\//, "").split("/")[0];
  }
}

/**
 * Upserts the Firebase user, then upserts courses + enrollments from an IC fetch.
 * Records a GradeHistory snapshot only when grade actually changes.
 * Detects newly-graded assignments and logs them to the advisor feed.
 *
 * IC course/section IDs are only unique within a district's IC instance, so
 * every course upsert is scoped to a District row (see prisma schema) rather
 * than assumed globally unique.
 */
export async function syncICCoursesToDB(
  firebaseUid: string,
  email: string,
  displayName: string,
  districtHostname: string,
  courses: SyncableCourse[],
  icPersonId?: string | null
) {
  const district = await prisma.district.upsert({
    where: { hostname: districtHostname },
    create: { hostname: districtHostname },
    update: {},
  });

  // 1. Upsert the user (keyed on Firebase UID). icPersonId is included on
  // every sync (not just at creation) so any row missing it self-heals —
  // belt-and-suspenders alongside the immediate backfill in /api/ic/auth.
  const user = await prisma.user.upsert({
    where: { firebaseUid },
    create: {
      firebaseUid,
      email,
      displayName,
      districtId: district.id,
      icPersonId: icPersonId ?? undefined,
    },
    update: {
      email,
      displayName,
      districtId: district.id,
      icPersonId: icPersonId ?? undefined,
      updatedAt: new Date(),
    },
  });

  const now = new Date();

  // 2. Upsert every course first, so per-user history and assignments can be loaded in two queries
  // instead of one (or two) per course / assignment.
  const courseRows = new Map<string, { id: string }>();
  for (const c of courses) {
    const courseType = normalizeCourseType(c.courseType);
    const row = await prisma.course.upsert({
      where: { districtId_icCourseId: { districtId: district.id, icCourseId: c.id } },
      create: {
        districtId: district.id,
        icCourseId: c.id,
        name: c.name,
        courseCode: c.courseCode,
        term: c.term,
        courseType,
        teacher: c.teacher ?? null,
        source: "INFINITE_CAMPUS",
      },
      update: {
        name: c.name,
        courseCode: c.courseCode,
        term: c.term,
        courseType,
        teacher: c.teacher ?? null,
        updatedAt: now,
      },
    });
    courseRows.set(c.id, row);
  }

  const courseIds = [...courseRows.values()].map((r) => r.id);
  const latestHistory = new Map(
    (
      await prisma.gradeHistory.findMany({
        where: { userId: user.id, courseId: { in: courseIds } },
        orderBy: { recordedAt: "desc" },
        distinct: ["courseId"],
      })
    ).map((h) => [h.courseId, h])
  );
  const knownAssignments = new Map(
    (await prisma.assignmentGrade.findMany({ where: { userId: user.id, courseId: { in: courseIds } } })).map((a) => [
      `${a.courseId}|${a.assignmentKey}`,
      a,
    ])
  );

  // First sync for this user: nothing is "newly" graded, so don't log every existing grade.
  const firstSync = knownAssignments.size === 0;

  // Courses IC no longer returns (dropped, or a finished term) stop showing up in the cached list.
  await prisma.enrollment.updateMany({
    where: { userId: user.id, isActive: true, courseId: { notIn: courseIds } },
    data: { isActive: false },
  });

  for (const c of courses) {
    const course = courseRows.get(c.id)!;

    const icEnrollmentId = `${user.id}_${course.id}`;
    await prisma.enrollment.upsert({
      // userId is redundant with icEnrollmentId's construction (it's already
      // scoped by user.id), but explicit here so the ownership guard (see
      // packages/db/ownershipGuard.ts) can verify this query the same way
      // it verifies every other user-owned-model query.
      where: { icEnrollmentId, userId: user.id },
      create: {
        icEnrollmentId,
        userId: user.id,
        courseId: course.id,
        currentGrade: c.currentGrade,
        letterGrade: c.letterGrade,
        enrolledAt: now,
        isActive: true,
      },
      update: {
        currentGrade: c.currentGrade,
        letterGrade: c.letterGrade,
        isActive: true,
      },
    });

    // 3. Record a grade snapshot only when the grade actually changed
    if (c.currentGrade != null) {
      const prevHistory = latestHistory.get(course.id) ?? null;

      const gradeChanged =
        prevHistory === null ||
        Math.abs(prevHistory.percentageGrade - c.currentGrade) >= 0.01;

      if (gradeChanged) {
        await prisma.gradeHistory.create({
          data: {
            userId: user.id,
            courseId: course.id,
            percentageGrade: c.currentGrade,
            gpaPoints: letterToGpaPoints(c.letterGrade || percentageToLetter(c.currentGrade)),
            letterGrade: c.letterGrade ?? "",
            missingCount: c.missingCount,
            recordedAt: now,
          },
        });

        // Log meaningful grade changes to the advisor feed
        if (prevHistory !== null && Math.abs(prevHistory.percentageGrade - c.currentGrade) >= 1) {
          await prisma.advisorLog.create({
            data: {
              userId: user.id,
              logType: "GRADE_ALERT",
              severity: c.currentGrade < prevHistory.percentageGrade ? "WARNING" : "INFO",
              title: `Grade updated in ${c.name}`,
              body: {
                courseName: c.name,
                newGrade: c.currentGrade,
                prevGrade: prevHistory.percentageGrade,
              },
              triggerData: { courseId: c.id },
            },
          });
        }
      }
    }

    // 4. Upsert assignment grades and notify on newly graded assignments
    if (c.assignments?.length) {
      for (const a of c.assignments) {
        const prev = knownAssignments.get(`${course.id}|${a.key}`) ?? null;

        await prisma.assignmentGrade.upsert({
          where: {
            userId_courseId_assignmentKey: {
              userId: user.id,
              courseId: course.id,
              assignmentKey: a.key,
            },
          },
          create: {
            userId: user.id,
            courseId: course.id,
            assignmentKey: a.key,
            name: a.name,
            score: a.score,
            maxScore: a.maxScore,
            dueDate: a.dueDate,
            gradedAt: now,
          },
          update: {
            score: a.score,
            maxScore: a.maxScore,
            gradedAt: now,
          },
        });

        // Log to the advisor feed when an assignment transitions from ungraded to graded
        const wasUngraded = prev === null || prev.score === null;
        const isNowGraded = a.score !== null;
        if (!firstSync && wasUngraded && isNowGraded) {
          await prisma.advisorLog.create({
            data: {
              userId: user.id,
              logType: "ASSIGNMENT_GRADED",
              severity: "INFO",
              title: `Assignment graded in ${c.name}`,
              body: {
                courseName: c.name,
                assignmentName: a.name,
                score: a.score,
                maxScore: a.maxScore,
              },
              triggerData: { courseId: c.id, assignmentKey: a.key },
            },
          });
        }
      }
    }
  }

  // 5. Save a GPA snapshot when GPA changes meaningfully
  const gradedForGpa = courses.filter((c) => c.currentGrade != null);
  if (gradedForGpa.length > 0) {
    const computed = calculateGpa(
      gradedForGpa.map((c) => ({
        courseId: c.id,
        courseName: c.name,
        percentage: c.currentGrade!,
        courseType: c.courseType,
        creditHours: 1,
      }))
    );
    const lastSnap = await prisma.gpaSnapshot.findFirst({
      where: { userId: user.id },
      orderBy: { recordedAt: "desc" },
    });
    const changed =
      !lastSnap ||
      Math.abs(lastSnap.unweightedGpa - computed.unweighted) >= 0.01 ||
      Math.abs(lastSnap.weightedGpa - computed.weighted) >= 0.01;
    if (changed) {
      const term = gradedForGpa[0].term ?? "";
      await prisma.gpaSnapshot.create({
        data: {
          userId: user.id,
          unweightedGpa: computed.unweighted,
          weightedGpa: computed.weighted,
          cumulativeGpa: computed.unweighted,
          termGpa: computed.weighted,
          term,
          recordedAt: now,
        },
      });
    }
  }

  // Prune history older than 30 days, but only on Sundays to avoid running on every sync
  if (new Date().getDay() === 0) {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    await prisma.gradeHistory.deleteMany({
      where: { userId: user.id, recordedAt: { lt: thirtyDaysAgo } },
    });
  }

  return user;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Returns cached enrollments for a user from the DB.
 * Always returns data if it exists; isStale=true means a background refresh is warranted.
 * Returns null only if no enrollments are stored at all.
 */
export async function getCachedCourses(
  firebaseUid: string
): Promise<{ courses: SyncableCourse[]; isStale: boolean } | null> {
  const user = await prisma.user.findUnique({
    where: { firebaseUid },
    include: {
      enrollments: {
        where: { isActive: true },
        include: { course: true },
        orderBy: { course: { name: "asc" } },
      },
    },
  });

  if (!user || user.enrollments.length === 0) return null;

  // Every sync touches User.updatedAt. (GradeHistory only gets a row when a grade changes, so it can't
  // tell "synced a minute ago, nothing changed" from "never synced".)
  const isStale = Date.now() - user.updatedAt.getTime() > CACHE_TTL_MS;

  const courseIds = user.enrollments.map((e) => e.courseId);
  const recentHistories = await prisma.gradeHistory.findMany({
    where: { userId: user.id, courseId: { in: courseIds } },
    orderBy: { recordedAt: "desc" },
    distinct: ["courseId"],
    select: { courseId: true, missingCount: true },
  });
  const missingMap = new Map(recentHistories.map((h) => [h.courseId, h.missingCount]));

  return {
    courses: user.enrollments.map((e) => ({
      id: e.course.icCourseId,
      name: e.course.name,
      courseCode: e.course.courseCode,
      term: e.course.term,
      courseType: e.course.courseType,
      currentGrade: e.currentGrade,
      letterGrade: e.letterGrade,
      missingCount: missingMap.get(e.courseId) ?? 0,
      teacher: e.course.teacher ?? null,
    })),
    isStale,
  };
}

function normalizeCourseType(type: string): "STANDARD" | "ADVANCED" | "HONORS" | "AP" | "DUAL_ENROLLMENT" {
  switch (type) {
    case "AP": return "AP";
    case "HONORS": return "HONORS";
    case "ADVANCED": return "ADVANCED";
    case "DUAL_ENROLLMENT": return "DUAL_ENROLLMENT";
    default: return "STANDARD";
  }
}
