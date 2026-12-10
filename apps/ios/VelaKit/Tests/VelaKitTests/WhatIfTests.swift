import XCTest
@testable import VelaKit

final class WhatIfTests: XCTestCase {
    private func a(_ id: String, _ score: Double?, _ possible: Double) -> ICDetailAssignment {
        ICDetailAssignment(id: id, name: id, pointsPossible: possible, score: score)
    }

    func testGroupScoreSkipsUnscoredAndZeroPointAssignments() {
        let list = [a("1", 8, 10), a("2", nil, 10), a("3", 5, 0)]
        XCTAssertEqual(try XCTUnwrap(calcGroupScore(list, mods: [:])), 80, accuracy: 0.001)
        XCTAssertNil(calcGroupScore([a("x", nil, 10)], mods: [:]))
    }

    func testEditedScoreDropAndExtras() {
        let list = [a("1", 8, 10), a("2", 10, 10)]
        XCTAssertEqual(try XCTUnwrap(calcGroupScore(list, mods: ["1": WhatIfMod(editedScore: 10)])), 100, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(calcGroupScore(list, mods: ["1": WhatIfMod(dropped: true)])), 100, accuracy: 0.001)
        XCTAssertNil(calcGroupScore(list, mods: ["1": WhatIfMod(dropped: true), "2": WhatIfMod(dropped: true)]))
        // An edited score also fills in a currently-missing (nil) one.
        XCTAssertEqual(try XCTUnwrap(calcGroupScore([a("m", nil, 10)], mods: ["m": WhatIfMod(editedScore: 9)])), 90, accuracy: 0.001)
        // Extras count even when nothing else does.
        let extra = CustomAssignment(name: "Hypothetical", score: 45, pointsPossible: 50)
        XCTAssertEqual(try XCTUnwrap(calcGroupScore([], mods: [:], extras: [extra])), 90, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(calcGroupScore(list, mods: [:], extras: [extra])), 63 / 70 * 100, accuracy: 0.001)
    }

    func testCourseGradeWeightedAndUnweighted() {
        let tests = ICAssignmentGroup(id: "t", name: "Tests", weight: 60, assignments: [a("t1", 90, 100)])
        let hw = ICAssignmentGroup(id: "h", name: "HW", weight: 40, assignments: [a("h1", 100, 100)])
        XCTAssertEqual(try XCTUnwrap(calcCourseGrade([tests, hw], mods: [:])), 94, accuracy: 0.001)
        // A category with nothing scored drops out of the weighting.
        let empty = ICAssignmentGroup(id: "e", name: "E", weight: 50, assignments: [a("e1", nil, 10)])
        XCTAssertEqual(try XCTUnwrap(calcCourseGrade([tests, empty], mods: [:])), 90, accuracy: 0.001)

        var t0 = tests; t0.weight = 0
        var h0 = hw; h0.weight = 0
        XCTAssertEqual(try XCTUnwrap(calcCourseGrade([t0, h0], mods: [:])), 95, accuracy: 0.001)
        XCTAssertNil(calcCourseGrade([], mods: [:]))

        // What-if: raising the test to 100 lifts the weighted grade to 100.
        XCTAssertEqual(try XCTUnwrap(calcCourseGrade([tests, hw], mods: ["t1": WhatIfMod(editedScore: 100)])), 100, accuracy: 0.001)
        XCTAssertEqual(
            try XCTUnwrap(calcCourseGrade([tests, hw], mods: [:], added: ["h": [CustomAssignment(name: "x", score: 0, pointsPossible: 100)]])),
            (90 * 60 + 50 * 40) / 100, accuracy: 0.001)
    }

    func testRequiredFinalScore() {
        // 90% now, final worth 20%, want 90% overall → need 90%.
        XCTAssertEqual(try XCTUnwrap(requiredFinalScore(currentGrade: 90, finalWeightPercent: 20, target: 90)), 90, accuracy: 0.001)
        XCTAssertEqual(try XCTUnwrap(requiredFinalScore(currentGrade: 80, finalWeightPercent: 25, target: 90)), 120, accuracy: 0.001)
        XCTAssertNil(requiredFinalScore(currentGrade: 80, finalWeightPercent: 0, target: 90))
        XCTAssertNil(requiredFinalScore(currentGrade: 80, finalWeightPercent: 100, target: 90))
        XCTAssertNil(requiredFinalScore(currentGrade: nil, finalWeightPercent: 20, target: 90))
    }
}

final class PointsBasedTests: XCTestCase {
    func testPointsBasedPoolsAllAssignments() {
        let g1 = ICAssignmentGroup(id: "a", name: "HW", weight: 0, assignments: [
            ICDetailAssignment(id: "1", name: "x", pointsPossible: 10, score: 10)])
        let g2 = ICAssignmentGroup(id: "b", name: "Test", weight: 0, assignments: [
            ICDetailAssignment(id: "2", name: "y", pointsPossible: 100, score: 50)])
        // 60/110, not the average of 100% and 50%
        XCTAssertEqual(calcCourseGrade([g1, g2], mods: [:])!, 60.0 / 110.0 * 100, accuracy: 0.001)
        let added = ["a": [CustomAssignment(name: "n", score: 20, pointsPossible: 20)]]
        XCTAssertEqual(calcCourseGrade([g1, g2], mods: [:], added: added)!, 80.0 / 130.0 * 100, accuracy: 0.001)
    }

    func testParseGpa() {
        let json = try! JSON(data: Data(#"{"a":{"cumulativeGPA":3.8,"weightedGPA":4.2}}"#.utf8))
        XCTAssertEqual(Parsers.parseGpa(json), ICGpa(weighted: 4.2, unweighted: 3.8))
        XCTAssertNil(Parsers.parseGpa(try! JSON(data: Data(#"{"gpa":0}"#.utf8))))
    }
}

final class FinalPointsTests: XCTestCase {
    func testRequiredFinalPoints() {
        // 450/500 now, final worth 100 points, want 90% -> need 540 - 450 = 90
        XCTAssertEqual(requiredFinalPoints(earned: 450, possible: 500, finalPoints: 100, target: 90)!, 90, accuracy: 0.001)
        XCTAssertNil(requiredFinalPoints(earned: 1, possible: 1, finalPoints: 0, target: 90))
    }
}

final class GpaValidationTests: XCTestCase {
    func testDropsImplausibleGpa() {
        let courses = [ICCourse(id: "1", name: "A", currentGrade: 94), ICCourse(id: "2", name: "B", currentGrade: 95)]
        XCTAssertNil(ICGpa(unweighted: 1.0).validated(against: courses))
        XCTAssertEqual(ICGpa(unweighted: 3.9).validated(against: courses), ICGpa(unweighted: 3.9))
        XCTAssertEqual(ICGpa(unweighted: 3.9).validated(against: []), ICGpa(unweighted: 3.9))
    }
}

final class TermGpaTests: XCTestCase {
    func testPerCourseTermGpaIsNotAStudentGpa() {
        let json = try! JSON(data: Data(#"[{"courses":[{"gradingTasks":[{"termGPA":1,"includedInTermGPA":true}]}]}]"#.utf8))
        XCTAssertNil(Parsers.parseGpa(json))
    }
}
