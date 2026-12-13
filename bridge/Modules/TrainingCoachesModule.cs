using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Threading;
using SI.Bindable;
using SI.Core;

namespace FM27StudioBridge
{
    internal static class TrainingCoachReadback
    {
        // These are the nine columns in the game's CoachAssignments table footer.
        // GameCategory is the "catg" code EventFmx(Un)AssignCoach expects; verified live (values >= 9 hit every category).
        public static readonly (string Id, string Property, int GameCategory)[] Categories =
        {
            ("att_tactical", "AttackingTacticalCategory", 6),
            ("att_technical", "AttackingTechnicalCategory", 7),
            ("def_tactical", "DefendingTacticalCategory", 2),
            ("def_technical", "DefendingTechnicalCategory", 3),
            ("pos_tactical", "PossessionTacticalCategory", 4),
            ("pos_technical", "PossessionTechnicalCategory", 5),
            ("goalkeeping", "GoalkeepingCategory", 1),
            ("fitness", "FitnessCategory", 0),
            ("set_pieces", "SetPiecesCategory", 8),
        };

        // FM27 CoachWorkload codes, verified against the CoachWorkload{Light,Average,...}Count tallies.
        public static string ParseWorkload(double? code)
        {
            if (!code.HasValue) return null;
            switch ((int)Math.Round(code.Value))
            {
                case 1: return "light";
                case 2: return "average";
                case 3: return "heavy";
                case 4: return "very_heavy";
                default: return null;
            }
        }

        // LeadCoachRating is a 0-20 range; only an exact value is a definite rating.
        public static int? ParseRating(double? minimum, double? maximum)
        {
            if (!minimum.HasValue || maximum != minimum) return null;
            double v = minimum.Value;
            return v >= 0 && v <= 20 && Math.Round(v) == v ? (int?)(int)v : null;
        }

        /// <summary>Half-star rating as drawn by FM27 (each star is 4 rating points).</summary>
        public static double StarsFromRating(int rating) => Math.Floor(rating / 2.0) / 2.0;
    }

    internal sealed partial class BridgeController
    {
        private void HandleTrainingCoaches(string expectedClubUid, Action<string> onDone)
        {
            const string managedTeam = "game.GameCurrentManager.ManagedClubTeam";
            const string assignments = managedTeam + ".TeamTraining.CoachAssignments";

            void fail(string error) => onDone($"{{\"ok\":false,\"categories\":[],\"error\":{MiniJson.Esc(error)}}}");
            if (!EnsureSubsystems(out var err)) { fail(err); return; }
            if (!long.TryParse(expectedClubUid, NumberStyles.None, CultureInfo.InvariantCulture, out long requestedClub) || requestedClub <= 0)
            {
                fail("Expected managed club UID is required.");
                return;
            }

            int saveGuid = _saveGuid;
            BindPathAsync(managedTeam + ".Club.UniqueId", 650, false, (_, clubTv) =>
            {
                if ((saveGuid != 0 && _saveGuid != saveGuid) || TvToLong(clubTv) != requestedClub)
                {
                    fail("The current managed team could not be verified.");
                    return;
                }
                BindPathAsync(assignments, 650, false, (__, rootTv) =>
                {
                    var root = rootTv?.Get();
                    if (root == null) { fail("FM27 did not expose the coach assignment table."); return; }
                    var props = new List<string> { "Assignments" };
                    foreach (var category in TrainingCoachReadback.Categories)
                    {
                        props.Add("CoachWorkload." + category.Property);
                        props.Add("LeadCoachRating." + category.Property + ".MinValue");
                        props.Add("LeadCoachRating." + category.Property + ".MaxValue");
                    }
                    BindObjProps(root, props, 900, false, (vals, ___) =>
                    {
                        var list = vals.GetValueOrDefault("Assignments")?.Get()?.TryCast<Il2CppSystem.Collections.Generic.List<TypedValue>>();
                        int count = list?.Count ?? 0;
                        var coachUids = new List<long>[TrainingCoachReadback.Categories.Length];
                        for (int i = 0; i < coachUids.Length; i++) coachUids[i] = new List<long>();
                        var assignableUids = new List<long>();
                        var sync = new object();
                        var itemProps = new List<string> { "Coach.UniqueId" };
                        foreach (var category in TrainingCoachReadback.Categories) itemProps.Add(category.Property + ".IsAssigned");

                        void finish()
                        {
                            try
                            {
                                if (saveGuid != 0 && _saveGuid != saveGuid) { fail("The save changed while reading coach assignments."); return; }
                                var sb = new StringBuilder();
                                bool hasData = false;
                                for (int c = 0; c < TrainingCoachReadback.Categories.Length; c++)
                                {
                                    var category = TrainingCoachReadback.Categories[c];
                                    string workload = TrainingCoachReadback.ParseWorkload(TvToDouble(vals.GetValueOrDefault("CoachWorkload." + category.Property)));
                                    int? rating = TrainingCoachReadback.ParseRating(
                                        TvToDouble(vals.GetValueOrDefault("LeadCoachRating." + category.Property + ".MinValue")),
                                        TvToDouble(vals.GetValueOrDefault("LeadCoachRating." + category.Property + ".MaxValue")));
                                    hasData |= workload != null || rating.HasValue;
                                    if (sb.Length > 0) sb.Append(',');
                                    sb.Append($"{{\"id\":{MiniJson.Esc(category.Id)},\"catg\":{MiniJson.Num(category.GameCategory)},\"workload\":{(workload == null ? "null" : MiniJson.Esc(workload))}");
                                    sb.Append($",\"rating\":{(rating.HasValue ? MiniJson.Num(rating.Value) : "null")}");
                                    sb.Append($",\"stars\":{(rating.HasValue ? MiniJson.Num(TrainingCoachReadback.StarsFromRating(rating.Value)) : "null")}");
                                    sb.Append(",\"coachUids\":[").Append(string.Join(",", coachUids[c].ConvertAll(u => MiniJson.Num(u)))).Append("]}");
                                }
                                if (!hasData) { fail("FM27 did not expose readable coach assignment ratings or workloads."); return; }
                                string assignable;
                                lock (sync) assignable = string.Join(",", assignableUids.ConvertAll(u => MiniJson.Num(u)));
                                onDone($"{{\"ok\":true,\"clubUid\":{MiniJson.Num(requestedClub)},\"assignableCoachUids\":[{assignable}],\"categories\":[{sb}]}}");
                            }
                            catch (Exception ex)
                            {
                                Plugin.WriteLog("HandleTrainingCoaches error: " + ex.Message);
                                fail("Could not read the current coach assignment table.");
                            }
                        }

                        if (count == 0) { finish(); return; }
                        int remaining = count;
                        for (int i = 0; i < count; i++)
                        {
                            Il2CppSystem.Object item = null;
                            try { item = list[i]?.Get(); } catch { }
                            if (item == null)
                            {
                                if (Interlocked.Decrement(ref remaining) == 0) finish();
                                continue;
                            }
                            BindObjProps(item, itemProps, 900, false, (iv, ____) =>
                            {
                                long uid = TvToLong(iv.GetValueOrDefault("Coach.UniqueId")) ?? 0;
                                if (uid > 0)
                                {
                                    lock (sync)
                                    {
                                        assignableUids.Add(uid);
                                        for (int c = 0; c < TrainingCoachReadback.Categories.Length; c++)
                                            if (TvToBool(iv.GetValueOrDefault(TrainingCoachReadback.Categories[c].Property + ".IsAssigned")))
                                                coachUids[c].Add(uid);
                                    }
                                }
                                if (Interlocked.Decrement(ref remaining) == 0) finish();
                            });
                        }
                    });
                });
            });
        }
    }
}
