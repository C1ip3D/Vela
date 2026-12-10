const m = {
  district: { upsert: jest.fn(async () => ({ id: "d1" })) },
  user: { upsert: jest.fn(async () => ({ id: "u1" })) },
  course: { upsert: jest.fn(async () => ({ id: "c1" })) },
  gradeHistory: { findMany: jest.fn(async () => []), create: jest.fn(), deleteMany: jest.fn() },
  assignmentGrade: { findMany: jest.fn(async (): Promise<unknown[]> => []), upsert: jest.fn() },
  enrollment: { updateMany: jest.fn(), upsert: jest.fn() },
  advisorLog: { create: jest.fn() },
  gpaSnapshot: { findFirst: jest.fn(async () => null), create: jest.fn() },
};
jest.mock("@vela/db", () => ({ prisma: m }));
jest.mock("@vela/domain", () => ({
  calculateGpa: () => ({ unweighted: 4, weighted: 4 }),
  percentageToLetter: () => "A",
  letterToGpaPoints: () => 4,
}));

import { syncICCoursesToDB, type SyncableCourse } from "../src/lib/syncIC";

const course = (score: number | null): SyncableCourse => ({
  id: "ic1", name: "Math", courseCode: "M1", term: "T1", courseType: "STANDARD",
  currentGrade: 90, letterGrade: "A", missingCount: 0,
  assignments: [{ key: "a1", name: "HW", score, maxScore: 10 }],
});
const graded = () => m.advisorLog.create.mock.calls.filter(([a]) => a.data.logType === "ASSIGNMENT_GRADED");

describe("syncICCoursesToDB assignment notes", () => {
  beforeEach(() => jest.clearAllMocks());

  it("writes no 'graded' notes on a user's first sync", async () => {
    await syncICCoursesToDB("uid", "e", "n", "h", [course(8)]);
    expect(graded()).toHaveLength(0);
  });

  it("writes one note when a known ungraded assignment becomes graded", async () => {
    m.assignmentGrade.findMany.mockResolvedValueOnce([{ courseId: "c1", assignmentKey: "a1", score: null }]);
    await syncICCoursesToDB("uid", "e", "n", "h", [course(8)]);
    expect(graded()).toHaveLength(1);
  });
});
