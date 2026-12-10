import Foundation

// Port of the what-if grade math in apps/mobile/app/(tabs)/courses/[courseId].tsx

/// A hypothetical change to one assignment: a different score, and/or dropped from the grade.
public struct WhatIfMod: Equatable, Sendable {
    public var editedScore: Double?
    public var dropped: Bool

    public init(editedScore: Double? = nil, dropped: Bool = false) {
        self.editedScore = editedScore
        self.dropped = dropped
    }
}

/// An imaginary assignment added to a category.
public struct CustomAssignment: Equatable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var score: Double
    public var pointsPossible: Double

    public init(id: String = UUID().uuidString, name: String, score: Double, pointsPossible: Double) {
        self.id = id; self.name = name; self.score = score; self.pointsPossible = pointsPossible
    }
}

/// Percent for one category: points earned / points possible over scored, non-dropped assignments plus extras.
/// Nil when nothing in the category counts yet.
public func calcGroupScore(
    _ assignments: [ICDetailAssignment],
    mods: [String: WhatIfMod],
    extras: [CustomAssignment] = []
) -> Double? {
    var earned = 0.0, possible = 0.0, counted = 0
    for a in assignments {
        let mod = mods[a.id]
        if mod?.dropped == true { continue }
        guard let score = mod?.editedScore ?? a.score, a.pointsPossible > 0 else { continue }
        earned += score
        possible += a.pointsPossible
        counted += 1
    }
    if counted == 0 && extras.isEmpty { return nil }
    for e in extras {
        earned += e.score
        possible += e.pointsPossible
    }
    return possible > 0 ? earned / possible * 100 : nil
}

/// True when the course is weighted by category (IC reports category weights); otherwise it's points-based.
public func isWeightedByCategory(_ groups: [ICAssignmentGroup]) -> Bool {
    groups.contains { $0.weight > 0 }
}

/// Course percent. Weighted courses combine category percents by category weight (categories with
/// nothing graded drop out and the rest renormalize). Points-based courses (no category weights) pool
/// every assignment: total points earned / total points possible.
public func calcCourseGrade(
    _ groups: [ICAssignmentGroup],
    mods: [String: WhatIfMod],
    added: [String: [CustomAssignment]] = [:]
) -> Double? {
    if isWeightedByCategory(groups) {
        var weightedSum = 0.0, totalWeight = 0.0
        for g in groups where g.weight > 0 {
            if let s = calcGroupScore(g.assignments, mods: mods, extras: added[g.id] ?? []) {
                weightedSum += s * g.weight
                totalWeight += g.weight
            }
        }
        return totalWeight > 0 ? weightedSum / totalWeight : nil
    }
    var earned = 0.0, possible = 0.0
    for g in groups {
        let t = groupTotals(g.assignments, mods: mods, extras: added[g.id] ?? [])
        earned += t.earned
        possible += t.possible
    }
    return possible > 0 ? earned / possible * 100 : nil
}

/// Earned / possible points for one category after mods and extras.
public func groupTotals(
    _ assignments: [ICDetailAssignment],
    mods: [String: WhatIfMod],
    extras: [CustomAssignment] = []
) -> (earned: Double, possible: Double) {
    var earned = 0.0, possible = 0.0
    for a in assignments {
        let mod = mods[a.id]
        if mod?.dropped == true { continue }
        guard let score = mod?.editedScore ?? a.score, a.pointsPossible > 0 else { continue }
        earned += score
        possible += a.pointsPossible
    }
    for e in extras { earned += e.score; possible += e.pointsPossible }
    return (earned, possible)
}

/// Score needed on a final worth `finalWeightPercent` of the grade to finish at `target`.
/// Nil unless the weight is strictly between 0 and 100 and a current grade is known.
public func requiredFinalScore(currentGrade: Double?, finalWeightPercent: Double, target: Double) -> Double? {
    guard let currentGrade, finalWeightPercent > 0, finalWeightPercent < 100 else { return nil }
    let w = finalWeightPercent / 100
    return (target - currentGrade * (1 - w)) / w
}

/// Total points earned / possible across every category (what a points-based course grades on).
public func coursePointTotals(
    _ groups: [ICAssignmentGroup],
    mods: [String: WhatIfMod] = [:],
    added: [String: [CustomAssignment]] = [:]
) -> (earned: Double, possible: Double) {
    groups.reduce((0.0, 0.0)) { acc, g in
        let t = groupTotals(g.assignments, mods: mods, extras: added[g.id] ?? [])
        return (acc.0 + t.earned, acc.1 + t.possible)
    }
}

/// Points-based courses: points needed on a final worth `finalPoints` to finish at `target` percent.
/// Nil unless `finalPoints` > 0.
public func requiredFinalPoints(earned: Double, possible: Double, finalPoints: Double, target: Double) -> Double? {
    guard finalPoints > 0 else { return nil }
    return target / 100 * (possible + finalPoints) - earned
}
