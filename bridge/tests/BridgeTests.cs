using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using FM.GamePlugin;
using FM27StudioBridge;

namespace BridgeTests
{
    internal static class Program
    {
        private static int _passed;
        private static int _failed;
        private static readonly List<string> _failures = new List<string>();
        private static string[] _probeDirs;

        private static Assembly OnAssemblyResolve(object sender, ResolveEventArgs args)
        {
            string simpleName = new AssemblyName(args.Name).Name;
            if (string.IsNullOrEmpty(simpleName) || _probeDirs == null) return null;
            for (int i = 0; i < _probeDirs.Length; i++)
            {
                string candidate = Path.Combine(_probeDirs[i], simpleName + ".dll");
                if (File.Exists(candidate))
                {
                    try { return Assembly.LoadFrom(candidate); }
                    catch { }
                }
            }
            return null;
        }

        private static void RegisterBepInExProbing()
        {
            string fmRoot = Environment.GetEnvironmentVariable("FM27_ROOT");
            if (string.IsNullOrWhiteSpace(fmRoot))
                fmRoot = @"B:\_AntiDenuvo\Football Manager 27";
            _probeDirs = new[]
            {
                Path.Combine(fmRoot, "BepInEx", "core"),
                Path.Combine(fmRoot, "BepInEx", "interop")
            };
            AppDomain.CurrentDomain.AssemblyResolve += OnAssemblyResolve;
        }

        private static void Check(bool condition, string name, string detail = null)
        {
            if (condition)
            {
                _passed++;
            }
            else
            {
                _failed++;
                string msg = string.IsNullOrEmpty(detail) ? name : $"{name} ({detail})";
                _failures.Add(msg);
                Console.Error.WriteLine("FAIL: " + msg);
            }
        }

        private static void Equal<T>(T expected, T actual, string name)
        {
            bool eq = EqualityComparer<T>.Default.Equals(expected, actual);
            Check(eq, name, eq ? null : $"expected={expected}, actual={actual}");
        }

        private static int Main()
        {
            RegisterBepInExProbing();
            return RunAllTests();
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static int RunAllTests()
        {
            TestPluginVersionAndCapabilities();
            TestSimilarityHelperBackwardsCompat();
            TestSanitizeContractExpiry();
            TestResolveEffectiveMaxAge();
            TestComputePhase1Priority();
            TestComputeSmartScanTargetRowsAndBandBuckets();
            TestBuildAdaptiveScanIndices();
            TestBuildEliteClubProbeIndices();
            TestCoreCompanionHelpers();
            TestSafeScanUpperBound();
            TestSmartScoutHelperBasics();
            TestSmartScoutBuildScanIndices();
            TestSmartScoutCompareResults();
            TestParseScoutFilterCriteria();
            TestPositionTokenExtractionAndScoutPositionMatching();
            TestFinanceEditorTableClassification();
            TestFinanceEditorValueParsers();
            TestFinanceEditorSponsorParsing();
            TestFinanceEditorClauseParsing();
            TestFinanceEditorDebtParsingAndJson();
            TestFinanceEditorDeduplicationAndMerging();
            TestVietnameseLiveFm27FinanceAndFixtureFixes();
            TestWriteRefreshAndFieldMetaOptionHelpers();
            TestSilentDropRejectionLockedZeroAndCanonicalActions();
            TestHybridRamCodecAndRegistry();
            TestHybridRamEngineSyntheticEndToEndAndSafetyGates();
            TestDirectRamBatchMultiPersonAndModes();
            TestRamTurboWorldScanners();
            TestV630CircuitBreakerQuarantineAndRamReaders();
            TestV631FortressSafetyGuards();
            TestV632StaffAndOppositionRamReaders();
            TestV633NativeReadGateAndBoundedWindow();
            TestHttpBindRetryCoordinator();
            TestSearchBucketQuotaHelper();
            TestGenderFlagHelper();
            TestGameToolsAndExtendedDbTables();
            TestExtendedMultiTableRamAndNativeActions();
            TestPhase2ExtendedOffsetsStandsDualNationAndClubTeams();
            TestGamePluginRealPeSelfResolution();
            TestTableRowVerificationAndLanguageBucket();
            TestLanguageRamBulkContextualAndGuards();
            TestRamPhase3InjuriesClubFinancesAndPersonIntel();
            TestRamPhase4ContractClausesAndReleaseClauseScanner();
            TestRamNationClubsScanner();
            TestTrainingCoachReadback();
            TestClubAuditUnhappiness();
            TestRecordEventHelper();
            TestPartnershipsTargetIndexAndStaleGuard();
            TestAutoSimHelperAndSafety();
            TestClubKitFieldInclusionHelper();

            Console.WriteLine($"BridgeTests summary: {_passed} passed, {_failed} failed (total {_passed + _failed})");
            if (_failed > 0)
            {
                Console.Error.WriteLine("Failed assertions:");
                for (int i = 0; i < _failures.Count; i++)
                    Console.Error.WriteLine($"  - {_failures[i]}");
                return 1;
            }
            return 0;
        }

        private static void TestRecordEventHelper()
        {
            Check(RecordEventHelper.TryParseFields("indx=117841, catg=8", out var f, out _), "Parses FourCC int fields");
            Equal(2, f.Count, "Two record fields");
            Equal(0x696E6478u, f[0].Key, "indx FourCC id");
            Equal(8, f[1].Value, "catg value");
            Check(!RecordEventHelper.TryParseFields("index=1", out _, out _), "Rejects non-FourCC keys");
            Check(!RecordEventHelper.TryParseFields("", out _, out _), "Rejects empty fields");
            Check(RecordEventHelper.TryParseDbIndex("p_2002087937_db_117841", out int db) && db == 117841, "Parses db index from refKey");
            Check(!RecordEventHelper.TryParseDbIndex("p_2002087937", out _), "No db index in refKey");
        }

        private static void TestClubAuditUnhappiness()
        {
            Check(!ClubAuditHelper.ComputeIsUnhappy(80, 1, 15), "A minor negative with very good morale is not unhappiness");
            Check(!ClubAuditHelper.ComputeIsUnhappy(80, 3, 18), "Negatives with superb morale are not unhappiness");
            Check(ClubAuditHelper.ComputeIsUnhappy(80, 1, 9), "A negative with low morale is unhappiness");
            Check(ClubAuditHelper.ComputeIsUnhappy(-10, 0, 15), "Negative hierarchy happiness is unhappiness");
            Check(ClubAuditHelper.ComputeIsUnhappy(null, 0, 4), "Very low morale is unhappiness");
            Check(!ClubAuditHelper.ComputeIsUnhappy(null, 2, 0), "Unknown morale does not turn negatives into unhappiness");
        }

        private static void TestTrainingCoachReadback()
        {
            Equal(9, TrainingCoachReadback.Categories.Length, "Training table exposes nine game columns");
            Equal(9, TrainingCoachReadback.Categories.Select(category => category.Id).Distinct().Count(), "Training table IDs are distinct");
            Equal(9, TrainingCoachReadback.Categories.Select(category => category.GameCategory).Distinct().Count(), "Game category codes are distinct");
            Check(TrainingCoachReadback.Categories.All(category => category.GameCategory >= 0 && category.GameCategory <= 8), "Game category codes are 0-8");
            Equal("light", TrainingCoachReadback.ParseWorkload(1), "Workload code 1 is light");
            Equal("average", TrainingCoachReadback.ParseWorkload(2), "Workload code 2 is average");
            Equal("very_heavy", TrainingCoachReadback.ParseWorkload(4), "Workload code 4 is very heavy");
            Equal<string>(null, TrainingCoachReadback.ParseWorkload(0), "Unknown workload code");
            Equal<string>(null, TrainingCoachReadback.ParseWorkload(null), "Missing workload");
            Equal<int?>(18, TrainingCoachReadback.ParseRating(18, 18), "Exact lead coach rating");
            Equal<int?>(null, TrainingCoachReadback.ParseRating(16, 20), "Rating range stays unknown");
            Equal<int?>(null, TrainingCoachReadback.ParseRating(21, 21), "Out-of-scale rating is rejected");
            Equal(4.5, TrainingCoachReadback.StarsFromRating(18), "18/20 is 4.5 stars");
            Equal(4.5, TrainingCoachReadback.StarsFromRating(19), "19/20 is still 4.5 stars");
            Equal(5.0, TrainingCoachReadback.StarsFromRating(20), "20/20 is 5 stars");

            Equal<int?>(97, TeamCohesionHelper.NormalizePct(97), "Cohesion 97 stays 97%");
            Equal<int?>(55, TeamCohesionHelper.NormalizePct(5500), "Cohesion on 0-10000 scale is scaled");
            Equal<int?>(null, TeamCohesionHelper.NormalizePct(-1), "Negative cohesion is unknown");
            Equal<int?>(null, TeamCohesionHelper.NormalizePct(null), "Missing cohesion is unknown");
            Equal(0x41316B51u, TeamCohesionHelper.CohesionValueKey, "Cohesion key is FourCC A1kQ");
        }

        private static void TestPluginVersionAndCapabilities()
        {
            Equal("7.4.0", Plugin.BridgeVersion, "Plugin.BridgeVersion is 7.4.0");
            Check(Plugin.BridgeCapabilities.Contains("ram_injuries"), "Capabilities include ram_injuries");
            Check(Plugin.BridgeCapabilities.Contains("ram_club_finances"), "Capabilities include ram_club_finances");
            Check(Plugin.BridgeCapabilities.Contains("ram_person_intel"), "Capabilities include ram_person_intel");
            Check(Plugin.BridgeCapabilities.Contains("ram_contract_clauses"), "Capabilities include ram_contract_clauses");
            Check(Plugin.BridgeCapabilities.Contains("ram_release_clauses"), "Capabilities include ram_release_clauses");
            Check(Plugin.BridgeCapabilities.Contains("ram_nation_clubs"), "Capabilities include ram_nation_clubs");
            Check(Plugin.BridgeCapabilities.Contains("multi_write_refresh"), "Capabilities include multi_write_refresh");
            Check(Plugin.BridgeCapabilities.Contains("turbo_write_refresh"), "Capabilities include turbo_write_refresh");
            Check(Plugin.BridgeCapabilities.Contains("hybrid_ram_turbo"), "Capabilities include hybrid_ram_turbo");
            Check(Plugin.BridgeCapabilities.Contains("ram_direct_batch"), "Capabilities include ram_direct_batch");
            Check(Plugin.BridgeCapabilities.Contains("ram_world_scanner"), "Capabilities include ram_world_scanner");
            Check(Plugin.BridgeCapabilities.Contains("ram_tactics_read"), "Capabilities include ram_tactics_read");
            Check(Plugin.BridgeCapabilities.Contains("ram_dynamics_read"), "Capabilities include ram_dynamics_read");
            Check(Plugin.BridgeCapabilities.Contains("ram_staff_read"), "Capabilities include ram_staff_read");
            Check(Plugin.BridgeCapabilities.Contains("ram_opposition_read"), "Capabilities include ram_opposition_read");
            Check(Plugin.BridgeCapabilities.Contains("native_read_gate"), "Capabilities include native_read_gate");
            Check(Plugin.BridgeCapabilities.Contains("bindable_window_throttle"), "Capabilities include bindable_window_throttle");
            Check(Plugin.BridgeCapabilities.Contains("ram_circuit_breaker"), "Capabilities include ram_circuit_breaker");
            Check(Plugin.BridgeCapabilities.Contains("cooperative_cancel"), "Capabilities include cooperative_cancel");
            Check(Plugin.BridgeCapabilities.Contains("bridge_logs"), "Capabilities include bridge_logs");
            Check(Plugin.BridgeCapabilities.Contains("fortress_safety"), "Capabilities include fortress_safety");
            Check(Plugin.BridgeCapabilities.Contains("read_only_lock"), "Capabilities include read_only_lock");
            Check(Plugin.BridgeCapabilities.Contains("ram_write_killswitch"), "Capabilities include ram_write_killswitch");
            Check(Plugin.BridgeCapabilities.Contains("save_guid_write_guard"), "Capabilities include save_guid_write_guard");
            Check(Plugin.BridgeCapabilities.Contains("csrf_origin_guard"), "Capabilities include csrf_origin_guard");
            Check(Plugin.BridgeCapabilities.Contains("similar_players"), "Capabilities include similar_players");
            Check(Plugin.BridgeCapabilities.Contains("opposition_scout"), "Capabilities include opposition_scout");
            Check(Plugin.BridgeCapabilities.Contains("club_audit"), "Capabilities include club_audit");
            Check(Plugin.BridgeCapabilities.Contains("tactics"), "Capabilities include tactics");
            Check(Plugin.BridgeCapabilities.Contains("datahub"), "Capabilities include datahub");
            Check(Plugin.BridgeCapabilities.Contains("finances"), "Capabilities include finances");
            Check(Plugin.BridgeCapabilities.Contains("dynamics"), "Capabilities include dynamics");
            Check(Plugin.BridgeCapabilities.Contains("fixtures"), "Capabilities include fixtures");
            Check(Plugin.BridgeCapabilities.Contains("bargains"), "Capabilities include bargains");
            Check(DynamicsHelper.ClubDynamicsProps.Contains("CurrentDressingRoomAtmosphere"), "Dynamics probes CurrentDressingRoomAtmosphere");
            Check(DynamicsHelper.ClubDynamicsProps.Contains("CurrentDynamicSupportValue100"), "Dynamics probes CurrentDynamicSupportValue100");
            Check(DynamicsHelper.ClubDynamicsProps.Contains("HumanActivePromisesMadeList"), "Dynamics probes HumanActivePromisesMadeList");
            Check(Plugin.BridgeCapabilities.Contains("coaching_stars"), "Capabilities include coaching_stars");
            Check(Plugin.BridgeCapabilities.Contains("smart_scout"), "Capabilities include smart_scout");
        }

        private static void TestSimilarityHelperBackwardsCompat()
        {
            // Constants
            Equal(23, SimilarityHelper.DefaultMaxAge, "DefaultMaxAge");
            Equal(42, SimilarityHelper.DefaultActiveMaxAge, "DefaultActiveMaxAge");
            Equal(14, SimilarityHelper.MinMaxAge, "MinMaxAge");
            Equal(55, SimilarityHelper.MaxMaxAge, "MaxMaxAge");
            Equal(99, SimilarityHelper.UnlimitedAge, "UnlimitedAge");
            Equal(6800, SimilarityHelper.EliteClubMinReputation, "EliteClubMinReputation");
            Equal(14, SimilarityHelper.MaxEliteClubsToHarvest, "MaxEliteClubsToHarvest");
            Equal(16, SimilarityHelper.SmartProbeAnchors.Length, "SmartProbeAnchors count");
            Equal(16, SimilarityHelper.GkAttrKeys.Length, "GkAttrKeys length");
            Equal(16, SimilarityHelper.OutfieldAttrKeys.Length, "OutfieldAttrKeys length");

            // ClampMaxAge preserved for backwards compatibility
            Equal(23, SimilarityHelper.ClampMaxAge(null), "ClampMaxAge(null) == 23");
            Equal(99, SimilarityHelper.ClampMaxAge(0), "ClampMaxAge(0) == UnlimitedAge");
            Equal(99, SimilarityHelper.ClampMaxAge(-3), "ClampMaxAge(-3) == UnlimitedAge");
            Equal(14, SimilarityHelper.ClampMaxAge(10), "ClampMaxAge(10) == MinMaxAge");
            Equal(21, SimilarityHelper.ClampMaxAge(21), "ClampMaxAge(21) == 21");
            Equal(55, SimilarityHelper.ClampMaxAge(55), "ClampMaxAge(55) == 55");
            Equal(55, SimilarityHelper.ClampMaxAge(90), "ClampMaxAge(90) == MaxMaxAge");

            // ClampMinPa / ClampContractMonths / ResolveEffectiveContractMonths
            Equal(0, SimilarityHelper.ClampMinPa(null), "ClampMinPa(null)");
            Equal(0, SimilarityHelper.ClampMinPa(-5), "ClampMinPa(-5)");
            Equal(150, SimilarityHelper.ClampMinPa(150), "ClampMinPa(150)");
            Equal(200, SimilarityHelper.ClampMinPa(250), "ClampMinPa(250)");

            Equal(0, SimilarityHelper.ClampContractMonths(null), "ClampContractMonths(null)");
            Equal(12, SimilarityHelper.ClampContractMonths(12), "ClampContractMonths(12)");
            Equal(120, SimilarityHelper.ClampContractMonths(300), "ClampContractMonths(300)");
            Equal(0, SimilarityHelper.ResolveEffectiveContractMonths(true, 12), "FreeAgent overrides contractMonths");
            Equal(12, SimilarityHelper.ResolveEffectiveContractMonths(false, 12), "Non-freeAgent keeps contractMonths");

            // ClampLimit / ClampScanLimit
            Equal(15, SimilarityHelper.ClampLimit(null), "ClampLimit(null)");
            Equal(1, SimilarityHelper.ClampLimit(0), "ClampLimit(0)");
            Equal(25, SimilarityHelper.ClampLimit(100), "ClampLimit(100)");
            Equal(420, SimilarityHelper.ClampScanLimit(null), "ClampScanLimit(null)");
            Equal(60, SimilarityHelper.ClampScanLimit(10), "ClampScanLimit(10)");
            Equal(900, SimilarityHelper.ClampScanLimit(2000), "ClampScanLimit(2000)");

            // ComputeMaxRawRows / ComputePhase1EarlyStopTarget
            Equal(420, SimilarityHelper.ComputeMaxRawRows(420, false, 0, false), "ComputeMaxRawRows standard");
            Equal(1680, SimilarityHelper.ComputeMaxRawRows(420, true, 0, false), "ComputeMaxRawRows GK expands 4x");
            Equal(2400, SimilarityHelper.ComputeMaxRawRows(900, false, 12, false), "ComputeMaxRawRows capped at 2400");
            Equal(0, SimilarityHelper.ComputePhase1EarlyStopTarget(false, 0, false), "EarlyStop standard == 0");
            Equal(90, SimilarityHelper.ComputePhase1EarlyStopTarget(false, 0, true), "EarlyStop freeAgent == 90");
            Equal(240, SimilarityHelper.ComputePhase1EarlyStopTarget(true, 0, false), "EarlyStop GK == 240");

            // Position compatibility
            Equal(1.0, SimilarityHelper.ComputePositionCompatibility("AM (C)", "M/AM (C)"), "Exact pos match AM(C) vs M/AM(C)");
            Equal(1.0, SimilarityHelper.ComputePositionCompatibility("AM (RLC)", "AML"), "Exact pos match AM(RLC) vs AML");
            Equal(0.5, SimilarityHelper.ComputePositionCompatibility("AMC", "ST"), "Zone match AMC vs ST (ATT)");
            Equal(0.0, SimilarityHelper.ComputePositionCompatibility("DC", "ST"), "Mismatch DC vs ST");
            Equal(0.0, SimilarityHelper.ComputePositionCompatibility("GK", "MC"), "Mismatch GK vs MC");
            Equal(-1.0, SimilarityHelper.ComputePositionCompatibility("", "MC"), "Unknown source pos returns -1");

            // ComputeSimilarity
            int[] bruno = new[] { 15, 14, 18, 17, 16, 18, 16, 16, 16, 16, 13, 14, 17, 11, 11, 10 };
            int[] pedri = new[] { 13, 17, 18, 18, 18, 18, 17, 16, 16, 17, 14, 15, 16, 10, 12, 11 };
            int[] weak = new[] { 5, 6, 7, 6, 7, 6, 7, 6, 6, 6, 8, 8, 7, 14, 15, 15 };

            int selfSim = SimilarityHelper.ComputeSimilarity(bruno, bruno, "AM (C)", "AM (C)", SimilarityHelper.OutfieldAttrKeys, out var selfTop);
            Equal(100, selfSim, "Identical vector + exact pos == 100");
            Equal(4, selfTop.Count, "Top matching attrs count == 4");

            int simPedri = SimilarityHelper.ComputeSimilarity(bruno, pedri, "AM (C)", "M/AM (C)");
            int simWeak = SimilarityHelper.ComputeSimilarity(bruno, weak, "AM (C)", "DC");
            Check(simPedri >= 85, "Bruno vs Pedri high similarity", $"got {simPedri}");
            Check(simPedri > simWeak + 30, "Pedri vastly beats mismatched weak defender", $"pedri={simPedri}, weak={simWeak}");
            Equal(0, SimilarityHelper.ComputeSimilarity(new int[16], bruno, "AMC", "AMC"), "Zero vector yields 0");
        }

        private static void TestSanitizeContractExpiry()
        {
            // Null / empty / whitespace
            Equal("", SimilarityHelper.SanitizeContractExpiry(null), "Sanitize(null)");
            Equal("", SimilarityHelper.SanitizeContractExpiry(""), "Sanitize(empty)");
            Equal("", SimilarityHelper.SanitizeContractExpiry("   "), "Sanitize(whitespace)");

            // FM27 sentinel & out-of-range dates MUST be stripped to ""
            Equal("", SimilarityHelper.SanitizeContractExpiry("1900-01-02"), "Sanitize FM27 sentinel 1900-01-02");
            Equal("", SimilarityHelper.SanitizeContractExpiry("02/01/1900"), "Sanitize FM27 sentinel 02/01/1900");
            Equal("", SimilarityHelper.SanitizeContractExpiry("1946-05-14"), "Sanitize FM27 sentinel 1946-05-14");
            Equal("", SimilarityHelper.SanitizeContractExpiry("14/05/1946"), "Sanitize FM27 sentinel 14/05/1946");
            Equal("", SimilarityHelper.SanitizeContractExpiry("30 Jun 1900"), "Sanitize textual 1900 date");
            Equal("", SimilarityHelper.SanitizeContractExpiry("Jun 1900"), "Sanitize partial month/year 1900");
            Equal("", SimilarityHelper.SanitizeContractExpiry("0000-00-00"), "Sanitize 0000-00-00");
            Equal("", SimilarityHelper.SanitizeContractExpiry("1899-12-31"), "Sanitize year < 1900");
            Equal("", SimilarityHelper.SanitizeContractExpiry("2019-12-31"), "Sanitize year 2019 (< 2020)");
            Equal("", SimilarityHelper.SanitizeContractExpiry("2101-01-01"), "Sanitize year 2101 (> 2100)");
            Equal("", SimilarityHelper.SanitizeContractExpiry("2199-06-30"), "Sanitize year 2199 (> 2150)");
            Equal("", SimilarityHelper.SanitizeContractExpiry("DateTime { Data1 = 0 }"), "Sanitize raw record dump");
            Equal("", SimilarityHelper.SanitizeContractExpiry("[%date#1-short]"), "Sanitize raw translation token");

            // Valid contract dates MUST be preserved (trimmed)
            Equal("2028-06-30", SimilarityHelper.SanitizeContractExpiry("2028-06-30"), "Sanitize valid ISO 2028-06-30");
            Equal("2028-06-30", SimilarityHelper.SanitizeContractExpiry("  2028-06-30  "), "Sanitize trims whitespace");
            Equal("30/6/2029", SimilarityHelper.SanitizeContractExpiry("30/6/2029"), "Sanitize valid DMY 30/6/2029");
            Equal("30/06/2027", SimilarityHelper.SanitizeContractExpiry("30/06/2027"), "Sanitize valid DMY 30/06/2027");
            Equal("30 Jun 2027", SimilarityHelper.SanitizeContractExpiry("30 Jun 2027"), "Sanitize valid textual date");
            Equal("Jun 2028", SimilarityHelper.SanitizeContractExpiry("Jun 2028"), "Sanitize valid partial month/year");
            Equal("2020-01-01", SimilarityHelper.SanitizeContractExpiry("2020-01-01"), "Sanitize inclusive lower bound 2020");
            Equal("2100-12-31", SimilarityHelper.SanitizeContractExpiry("2100-12-31"), "Sanitize inclusive upper bound 2100");
        }

        private static void TestResolveEffectiveMaxAge()
        {
            Equal(23, SimilarityHelper.ResolveEffectiveMaxAge(null, 31), "null -> DefaultMaxAge (23)");
            Equal(42, SimilarityHelper.ResolveEffectiveMaxAge(0, 31), "0 for 31yo -> DefaultActiveMaxAge (42)");
            Equal(42, SimilarityHelper.ResolveEffectiveMaxAge(-1, 25), "negative for 25yo -> 42");
            Equal(42, SimilarityHelper.ResolveEffectiveMaxAge(0, 38), "0 for 38yo -> max(42, 42) = 42");
            Equal(49, SimilarityHelper.ResolveEffectiveMaxAge(0, 45), "0 for 45yo -> 45+4 = 49");
            Equal(55, SimilarityHelper.ResolveEffectiveMaxAge(0, 54), "0 for 54yo -> capped at MaxMaxAge (55)");
            Equal(42, SimilarityHelper.ResolveEffectiveMaxAge(0, 0), "0 for unknown age 0 -> 42");
            Equal(21, SimilarityHelper.ResolveEffectiveMaxAge(21, 31), "21 -> 21");
            Equal(25, SimilarityHelper.ResolveEffectiveMaxAge(25, 31), "25 -> 25");
            Equal(14, SimilarityHelper.ResolveEffectiveMaxAge(10, 31), "10 -> MinMaxAge (14)");
            Equal(55, SimilarityHelper.ResolveEffectiveMaxAge(70, 31), "70 -> MaxMaxAge (55)");
        }

        private static void TestComputePhase1Priority()
        {
            // Bruno Fernandes sourceCa = 165
            double wirtz = SimilarityHelper.ComputePhase1Priority(1.0, 188, 172, 165);
            double pedri = SimilarityHelper.ComputePhase1Priority(1.0, 185, 170, 165);
            double nicoPaz = SimilarityHelper.ComputePhase1Priority(1.0, 175, 145, 165);
            double zoneHigh = SimilarityHelper.ComputePhase1Priority(0.5, 180, 165, 165);
            double mismatchHigh = SimilarityHelper.ComputePhase1Priority(0.0, 180, 165, 165);
            double lowRandomExact = SimilarityHelper.ComputePhase1Priority(1.0, 125, 95, 165);
            double lowRandomMismatch = SimilarityHelper.ComputePhase1Priority(0.0, 140, 90, 165);

            Check(wirtz > pedri, "Higher PA/CA Wirtz slightly ahead of Pedri", $"wirtz={wirtz}, pedri={pedri}");
            Check(pedri > nicoPaz, "Elite Pedri ahead of prospect Nico Paz", $"pedri={pedri}, paz={nicoPaz}");
            Check(nicoPaz > lowRandomExact, "High-PA exact-pos Nico Paz beats low-CA exact-pos random", $"paz={nicoPaz}, low={lowRandomExact}");
            Check(nicoPaz > lowRandomMismatch, "Exact-pos high-PA beats low-CA non-matching pos", $"paz={nicoPaz}, lowMis={lowRandomMismatch}");

            // Exact > zone > mismatch for equal CA/PA
            double exactEq = SimilarityHelper.ComputePhase1Priority(1.0, 160, 150, 150);
            double zoneEq = SimilarityHelper.ComputePhase1Priority(0.5, 160, 150, 150);
            double misEq = SimilarityHelper.ComputePhase1Priority(0.0, 160, 150, 150);
            Check(Math.Abs((exactEq - zoneEq) - 30.0) < 1e-6, "Exact pos beats zone pos by +30", $"diff={exactEq - zoneEq}");
            Check(Math.Abs((zoneEq - misEq) - 25.0) < 1e-6, "Zone pos beats mismatch by +25", $"diff={zoneEq - misEq}");
            Check(zoneHigh > mismatchHigh, "Zone high beats mismatch high");

            // Closeness bonus rewards CA close to sourceCa
            double closeCa = SimilarityHelper.ComputePhase1Priority(1.0, 170, 164, 165);
            double farCa = SimilarityHelper.ComputePhase1Priority(1.0, 170, 90, 165);
            Check(closeCa > farCa + 40.0, "CA closeness + CA weight beats distant low-CA", $"close={closeCa}, far={farCa}");

            // Zero sourceCa & negative ability guard
            double noSource = SimilarityHelper.ComputePhase1Priority(1.0, 150, 140, 0);
            Check(Math.Abs(noSource - (55.0 + 150 * 0.65 + 140 * 0.35)) < 1e-6, "sourceCa == 0 omits closeness bonus");
            double negGuard = SimilarityHelper.ComputePhase1Priority(0.0, -9, -5, 150);
            Equal(0.0, negGuard, "Negative PA/CA safely clamped to 0");
        }

        private static void TestComputeSmartScanTargetRowsAndBandBuckets()
        {
            Equal(600, SimilarityHelper.ComputeSmartScanTargetRows(420, false, 0, false, 0), "Smart target standard default -> 600");
            Equal(900, SimilarityHelper.ComputeSmartScanTargetRows(900, false, 0, false, 0), "Smart target scanLimit 900 -> 900");
            Equal(840, SimilarityHelper.ComputeSmartScanTargetRows(420, false, 0, false, 160), "Smart target minPa>=160 -> 840");
            Equal(1260, SimilarityHelper.ComputeSmartScanTargetRows(420, false, 0, true, 0), "Smart target freeAgent -> 1260");
            Equal(1260, SimilarityHelper.ComputeSmartScanTargetRows(420, false, 12, false, 0), "Smart target contractMonths -> 1260");
            Equal(1260, SimilarityHelper.ComputeSmartScanTargetRows(420, true, 0, false, 0), "Smart target GK -> 1260");
            Equal(1500, SimilarityHelper.ComputeSmartScanTargetRows(900, true, 12, false, 0), "Smart target GK+900 capped at 1500");

            Equal(0, SimilarityHelper.ResolveBandBucket(1200), "Band bucket for 1200 -> 0");
            Equal(5000, SimilarityHelper.ResolveBandBucket(5000), "Band bucket for 5000 -> 5000");
            Equal(58000, SimilarityHelper.ResolveBandBucket(60500), "Band bucket for 60500 -> 58000");
            Equal(155000, SimilarityHelper.ResolveBandBucket(180000), "Band bucket for 180000 -> 155000");
        }

        private static void TestBuildAdaptiveScanIndices()
        {
            // 1. Dead/retired bands skipped; active high band focused
            var probesDeadAndActive = new List<BandProbeStats>
            {
                new BandProbeStats { Anchor = 5000, Samples = 2, ValidRows = 2, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 10000, Samples = 2, ValidRows = 2, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 58000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 158 },
                new BandProbeStats { Anchor = 92000, Samples = 2, ValidRows = 0, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 }
            };
            var res1 = SimilarityHelper.BuildAdaptiveScanIndices(probesDeadAndActive, 200, 23, 120, 120000);
            Equal(120, res1.Count, "Dead+active produces exact targetCount=120");
            Equal(120, res1.Distinct().Count(), "Dead+active has no duplicates");
            Check(res1.All(x => x >= 58000 && x <= 120000), "Dead bands (5000, 10000, 0..4999) completely skipped");

            // 2. Young filter (maxAge <= 23) focuses heavily on young bands 42000..82000
            var probesRealisticFm27 = new List<BandProbeStats>
            {
                new BandProbeStats { Anchor = 5000, Samples = 2, ValidRows = 2, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 10000, Samples = 2, ValidRows = 2, ActivePlayers = 1, AgeMatches = 0, MaxCa = 148 },
                new BandProbeStats { Anchor = 16000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 0, MaxCa = 162 },
                new BandProbeStats { Anchor = 28000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 0, MaxCa = 155 },
                new BandProbeStats { Anchor = 50000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 152 },
                new BandProbeStats { Anchor = 58000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 160 },
                new BandProbeStats { Anchor = 66000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 148 },
                new BandProbeStats { Anchor = 74000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 140 },
                new BandProbeStats { Anchor = 92000, Samples = 2, ValidRows = 0, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 }
            };
            var resYoung = SimilarityHelper.BuildAdaptiveScanIndices(probesRealisticFm27, 19500, 21, 300, 115000);
            Equal(300, resYoung.Count, "Young scan count == 300");
            Equal(300, resYoung.Distinct().Count(), "Young scan deduplicated");
            Check(resYoung.All(x => x >= 0 && x <= 115000), "Young scan all in bounds");
            int youngBandHits = resYoung.Count(x => x >= 42000 && x <= 86000);
            Check(youngBandHits >= 220, "Young filter puts >73% of indices in 42000..82000 young bands", $"youngHits={youngBandHits}/300");
            Check(resYoung.Any(x => Math.Abs(x - 19500) <= 20), "Includes compact neighborhood around srcDbIdx=19500");
            Check(!resYoung.Any(x => x < 5000), "Never touches retired 0..4999 band");

            // 3. Prime + Young balanced scan when maxAge > 23 (e.g. Mọi tuổi = 42)
            var probesPrimeAndYoung = new List<BandProbeStats>
            {
                new BandProbeStats { Anchor = 5000, Samples = 2, ValidRows = 2, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 16000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 168 },
                new BandProbeStats { Anchor = 28000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 164 },
                new BandProbeStats { Anchor = 50000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 156 },
                new BandProbeStats { Anchor = 66000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 150 }
            };
            var resOpen = SimilarityHelper.BuildAdaptiveScanIndices(probesPrimeAndYoung, 19500, 42, 300, 115000);
            Equal(300, resOpen.Count, "Open age scan count == 300");
            Equal(300, resOpen.Distinct().Count(), "Open age scan deduplicated");
            int primeHits = resOpen.Count(x => x >= 16000 && x < 42000);
            int youngHitsOpen = resOpen.Count(x => x >= 42000 && x <= 82000);
            Check(primeHits >= 90 && youngHitsOpen >= 90, "Balanced prime + young bands for maxAge=42", $"prime={primeHits}, young={youngHitsOpen}");

            // Interleaving check: first 90 rows (1.5 waves) should touch >= 3 distinct bands
            var first90Buckets = new HashSet<int>(resOpen.Take(90).Select(SimilarityHelper.ResolveBandBucket));
            Check(first90Buckets.Count >= 3, "Round-robin interleaving spans >= 3 bands within first 90 rows", $"buckets={first90Buckets.Count}");

            // 4. Retired srcDbIdx (1000..4999) with NO active low probe skips srcDbIdx neighborhood
            var resRetiredSrc = SimilarityHelper.BuildAdaptiveScanIndices(probesPrimeAndYoung, 2500, 42, 120, 115000);
            Equal(120, resRetiredSrc.Count, "Retired srcDbIdx scan count == 120");
            Check(!resRetiredSrc.Any(x => x < 5000), "Retired srcDbIdx=2500 skipped when 0..4999 has no active probes");

            // 5. Active low probe allows srcDbIdx neighborhood in 1000..4999
            var probesWithActiveLow = new List<BandProbeStats>(probesPrimeAndYoung)
            {
                new BandProbeStats { Anchor = 2500, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 140 }
            };
            var resActiveLowSrc = SimilarityHelper.BuildAdaptiveScanIndices(probesWithActiveLow, 2500, 42, 120, 115000);
            Check(resActiveLowSrc.Any(x => Math.Abs(x - 2500) <= 10), "Active low probe allows srcDbIdx=2500 neighborhood");

            // 6. Tiny custom save fallback: NO probe >= 5000 has ValidRows > 0 -> exact [0..N)
            var probesTinySave = new List<BandProbeStats>
            {
                new BandProbeStats { Anchor = 5000, Samples = 2, ValidRows = 0, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 10000, Samples = 2, ValidRows = 0, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 58000, Samples = 2, ValidRows = 0, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 }
            };
            var resTiny = SimilarityHelper.BuildAdaptiveScanIndices(probesTinySave, 120, 23, 150, 3000);
            Equal(150, resTiny.Count, "Tiny save fallback count == 150");
            bool exactSequential = true;
            for (int i = 0; i < 150; i++)
            {
                if (resTiny[i] != i) { exactSequential = false; break; }
            }
            Check(exactSequential, "Tiny save fallback produces exact [0..149]");

            var resNullProbes = SimilarityHelper.BuildAdaptiveScanIndices(null, 50, 23, 40, 25);
            Equal(26, resNullProbes.Count, "Null probes clamped to maxDbIndex+1 (26)");
            Equal(0, resNullProbes[0], "Null probes starts at 0");
            Equal(25, resNullProbes[25], "Null probes ends at 25");

            // 7. Boundary clamp near maxDbIndex + deduplication + determinism
            var probesNearEnd = new List<BandProbeStats>
            {
                new BandProbeStats { Anchor = 60000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 150 }
            };
            var resEnd1 = SimilarityHelper.BuildAdaptiveScanIndices(probesNearEnd, 60010, 23, 100, 60020);
            var resEnd2 = SimilarityHelper.BuildAdaptiveScanIndices(probesNearEnd, 60010, 23, 100, 60020);
            Equal(100, resEnd1.Count, "Boundary near maxDbIndex still returns 100 indices");
            Equal(100, resEnd1.Distinct().Count(), "Boundary near maxDbIndex deduplicated");
            Check(resEnd1.All(x => x >= 0 && x <= 60020), "Boundary near maxDbIndex stays within [0..60020]");
            Check(resEnd1.SequenceEqual(resEnd2), "BuildAdaptiveScanIndices is 100% deterministic");

            // Degenerate args & all-zero-ActivePlayers fallback on populated high bands
            Equal(0, SimilarityHelper.BuildAdaptiveScanIndices(probesRealisticFm27, 1000, 23, 0, 100000).Count, "targetCount=0 -> empty");
            Equal(0, SimilarityHelper.BuildAdaptiveScanIndices(probesRealisticFm27, 1000, 23, 100, -1).Count, "maxDbIndex=-1 -> empty");

            var probesPopulatedNoActive = new List<BandProbeStats>
            {
                new BandProbeStats { Anchor = 5000, Samples = 2, ValidRows = 2, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 58000, Samples = 2, ValidRows = 2, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 }
            };
            var resPopNoActive = SimilarityHelper.BuildAdaptiveScanIndices(probesPopulatedNoActive, 100, 21, 80, 120000);
            Equal(80, resPopNoActive.Count, "Populated-but-0-active fallback still returns 80 indices");
            Equal(80, resPopNoActive.Distinct().Count(), "Populated-but-0-active deduplicated");
            Check(resPopNoActive.All(x => x >= 5000 && x <= 120000), "Populated-but-0-active avoids 0..4999 dead zone");
            Check(resPopNoActive.Count(x => x >= 58000) > resPopNoActive.Count(x => x < 58000), "Populated-but-0-active prefers young band 58000 for maxAge=21");

            // Duplicate anchors in probe list merge cleanly without duplicates in output
            var probesDupAnchor = new List<BandProbeStats>
            {
                new BandProbeStats { Anchor = 58000, Samples = 1, ValidRows = 1, ActivePlayers = 1, AgeMatches = 1, MaxCa = 140 },
                new BandProbeStats { Anchor = 58000, Samples = 1, ValidRows = 1, ActivePlayers = 1, AgeMatches = 1, MaxCa = 165 }
            };
            var resDupAnchor = SimilarityHelper.BuildAdaptiveScanIndices(probesDupAnchor, 200, 23, 60, 120000);
            Equal(60, resDupAnchor.Count, "Duplicate anchor probes return 60 indices");
            Equal(60, resDupAnchor.Distinct().Count(), "Duplicate anchor probes produce unique indices");
        }

        private static void TestBuildEliteClubProbeIndices()
        {
            // 1. Standard FM27 ownClubDbIdx inside 0..2800
            var clubs = SimilarityHelper.BuildEliteClubProbeIndices(680, 5000);
            Equal(96, clubs.Count, "Elite club probes count == 96");
            Equal(96, clubs.Distinct().Count(), "Elite club probes deduplicated");
            Check(clubs.All(x => x >= 0 && x <= 5000), "Elite club probes all in [0..5000]");
            Check(clubs.Contains(680), "Includes ownClubDbIdx (680)");
            Check(clubs.Contains(660) && clubs.Contains(700), "Includes ownClubDbIdx ±20 neighborhood");
            Check(clubs.Any(x => x <= 50), "Spread includes low club indices near 0");
            Check(clubs.Any(x => x >= 2700 && x <= 2800), "Spread reaches top of 0..2800 European range");

            // 2. Deterministic
            var clubs2 = SimilarityHelper.BuildEliteClubProbeIndices(680, 5000);
            Check(clubs.SequenceEqual(clubs2), "BuildEliteClubProbeIndices is 100% deterministic");

            // 3. Unknown ownClubDbIdx (< 0)
            var noOwn = SimilarityHelper.BuildEliteClubProbeIndices(-1, 5000);
            Equal(96, noOwn.Count, "Unknown ownClubDbIdx still yields 96 spread clubs");
            Equal(96, noOwn.Distinct().Count(), "Unknown ownClubDbIdx deduplicated");
            Check(noOwn.All(x => x >= 0 && x <= 2800), "Unknown ownClubDbIdx stays in 0..2800");
            Check(noOwn.Contains(0) && noOwn.Contains(2800), "Spread covers 0 through 2800");

            // 4. ownClubDbIdx == 0 edge
            var edgeZero = SimilarityHelper.BuildEliteClubProbeIndices(0, 5000);
            Equal(96, edgeZero.Count, "ownClubDbIdx=0 yields 96 clubs");
            Equal(96, edgeZero.Distinct().Count(), "ownClubDbIdx=0 deduplicated");
            Check(edgeZero.All(x => x >= 0 && x <= 5000), "ownClubDbIdx=0 never produces negative indices");
            Check(edgeZero.Contains(0) && edgeZero.Contains(20), "ownClubDbIdx=0 includes 0..20");

            // 5. ownClubDbIdx > 2800 (e.g. non-European club at 4500)
            var highOwn = SimilarityHelper.BuildEliteClubProbeIndices(4500, 10000);
            Equal(96, highOwn.Count, "ownClubDbIdx=4500 yields 96 clubs");
            Equal(96, highOwn.Distinct().Count(), "ownClubDbIdx=4500 deduplicated");
            Check(highOwn.Contains(4480) && highOwn.Contains(4500) && highOwn.Contains(4520), "Includes ownClubDbIdx=4500 ±20");
            Check(highOwn.Any(x => x <= 50) && highOwn.Any(x => x >= 2700 && x <= 2800), "Still spreads across 0..2800");

            // 6. Tiny maxDbIndex
            var tiny = SimilarityHelper.BuildEliteClubProbeIndices(10, 30);
            Equal(31, tiny.Count, "Tiny maxDbIndex=30 returns all 31 clubs");
            Equal(31, tiny.Distinct().Count(), "Tiny maxDbIndex=30 deduplicated");
            Check(tiny.All(x => x >= 0 && x <= 30), "Tiny maxDbIndex=30 in bounds");

            // 7. Invalid maxDbIndex
            Equal(0, SimilarityHelper.BuildEliteClubProbeIndices(10, -1).Count, "maxDbIndex=-1 -> empty");
        }

        private static void TestCoreCompanionHelpers()
        {
            // DateWriteHelper & GameDateFormatHelper
            Check(GameDateFormatHelper.TryParseToIsoDate("30/06/2028", out string dmyIso) && dmyIso == "2028-06-30", "DMY date parse");
            Check(GameDateFormatHelper.TryParseToIsoDate("2028-06-30", out string isoOut) && isoOut == "2028-06-30", "ISO date parse");
            Check(!GameDateFormatHelper.TryParseToIsoDate("DateTime { Data1 = 1 }", out _), "Rejects raw DateTime dump");

            // ScoutFilterHelper contract expiry check paired with SanitizeContractExpiry
            Check(ScoutFilterHelper.IsContractExpiringWithinMonths("2027-06-30", false, "2026-08-01", 12), "Contract within 12 months passes");
            Check(!ScoutFilterHelper.IsContractExpiringWithinMonths("2029-06-30", false, "2026-08-01", 12), "Contract in 3 years rejected");
            string sanitizedSentinel = SimilarityHelper.SanitizeContractExpiry("1900-01-02");
            Check(!ScoutFilterHelper.IsContractExpiringWithinMonths(sanitizedSentinel, false, "2026-08-01", 12), "Sanitized 1900-01-02 sentinel rejected");

            // RefKeyHelper
            Equal("p_12345_db_60000", RefKeyHelper.BuildRefKey(EntityCategory.Person, 12345, 60000), "RefKeyHelper Person uid+dbIdx");
            Equal("p_db_60000", RefKeyHelper.BuildRefKey(EntityCategory.Person, 0, 60000), "RefKeyHelper Person dbIdx only");
            Equal("c_680_db_680", RefKeyHelper.BuildRefKey(EntityCategory.Club, 680, 680), "RefKeyHelper Club uid+dbIdx");
            Check(
                RefKeyHelper.TryParseDbRefKey("p_12345_db_60000", out var pCat, out int pIdx, out long pUid)
                && pCat == EntityCategory.Person && pIdx == 60000 && pUid == 12345,
                "RefKeyHelper roundtrip parse");

            // EffectivePotential dynamic negative PA bands (FM midpoints)
            Equal(185L, ScoutFilterHelper.EffectivePotential(-10), "EffectivePotential(-10) == 185");
            Equal(175L, ScoutFilterHelper.EffectivePotential(-95), "EffectivePotential(-95) == 175");
            Equal(165L, ScoutFilterHelper.EffectivePotential(-9), "EffectivePotential(-9) == 165");
            Equal(165L, ScoutFilterHelper.EffectivePotential(165), "EffectivePotential(165) == 165");
        }

        private static void TestSafeScanUpperBound()
        {
            Equal(240_000, RefKeyHelper.SafeScanUpperBound(EntityCategory.Person), "SafeScanUpperBound(Person) == 240000");
            Equal(60_000, RefKeyHelper.SafeScanUpperBound(EntityCategory.Club), "SafeScanUpperBound(Club) == 60000");
            Equal(15_000, RefKeyHelper.SafeScanUpperBound(EntityCategory.Competition), "SafeScanUpperBound(Competition) == 15000");
            Equal(2_500, RefKeyHelper.SafeScanUpperBound(EntityCategory.Nation), "SafeScanUpperBound(Nation) == 2500");
            Equal(2_500, RefKeyHelper.SafeScanUpperBound(EntityCategory.NationalTeam), "SafeScanUpperBound(NationalTeam) == 2500");
            Equal(60_000, RefKeyHelper.SafeScanUpperBound(EntityCategory.Other), "SafeScanUpperBound(Other) default == 60000");

            // RefKeyHelper.MaxDbIndex preserved at 0x00FFFFFF for real live refKey parsing
            Equal(0x00FFFFFF, RefKeyHelper.MaxDbIndex, "MaxDbIndex remains 0x00FFFFFF");
            Check(
                RefKeyHelper.TryParseDbRefKey("p_999999_db_350000", out var highCat, out int highIdx, out long highUid)
                && highCat == EntityCategory.Person && highIdx == 350000 && highUid == 999999,
                "TryParseDbRefKey still parses live refKeys above SafeScanUpperBound");
        }

        private static void TestSmartScoutHelperBasics()
        {
            // Constants
            Equal(80, SmartScoutHelper.DefaultLimit, "SmartScout DefaultLimit");
            Equal(150, SmartScoutHelper.MaxLimit, "SmartScout MaxLimit");
            Equal(1, SmartScoutHelper.MinLimit, "SmartScout MinLimit");
            Equal(60, SmartScoutHelper.WaveSize, "SmartScout WaveSize");
            Equal(4500, SmartScoutHelper.Stage0SoftBudgetMs, "SmartScout Stage0SoftBudgetMs");
            Equal(11500, SmartScoutHelper.TotalSoftBudgetMs, "SmartScout TotalSoftBudgetMs");
            Equal(42, SmartScoutHelper.MaxEliteClubsToHarvest, "SmartScout MaxEliteClubsToHarvest");
            Equal(900, SmartScoutHelper.MaxElitePlayersToInspect, "SmartScout MaxElitePlayersToInspect");
            Equal(6500, SmartScoutHelper.EliteClubMinReputation, "SmartScout EliteClubMinReputation");

            // ClampLimit
            Equal(80, SmartScoutHelper.ClampLimit(null), "SmartScout ClampLimit(null) == 80");
            Equal(1, SmartScoutHelper.ClampLimit(0), "SmartScout ClampLimit(0) == 1");
            Equal(1, SmartScoutHelper.ClampLimit(-10), "SmartScout ClampLimit(-10) == 1");
            Equal(40, SmartScoutHelper.ClampLimit(40), "SmartScout ClampLimit(40) == 40");
            Equal(150, SmartScoutHelper.ClampLimit(150), "SmartScout ClampLimit(150) == 150");
            Equal(150, SmartScoutHelper.ClampLimit(500), "SmartScout ClampLimit(500) == 150");

            // ShouldRunEliteClubStage
            Check(SmartScoutHelper.ShouldRunEliteClubStage(null), "ShouldRunEliteClubStage(null) == true");
            Check(SmartScoutHelper.ShouldRunEliteClubStage(new ScoutFilterCriteria()), "ShouldRunEliteClubStage(general) == true");
            Check(SmartScoutHelper.ShouldRunEliteClubStage(new ScoutFilterCriteria { MinCa = 165, Role = "player" }), "ShouldRunEliteClubStage(superstar) == true");
            Check(SmartScoutHelper.ShouldRunEliteClubStage(new ScoutFilterCriteria { MaxAge = 21, MinPa = 160, Role = "player" }), "ShouldRunEliteClubStage(wonderkid) == true");
            Check(SmartScoutHelper.ShouldRunEliteClubStage(new ScoutFilterCriteria { Role = "gk" }), "ShouldRunEliteClubStage(gk) == true");
            Check(!SmartScoutHelper.ShouldRunEliteClubStage(new ScoutFilterCriteria { FreeAgentOnly = true }), "ShouldRunEliteClubStage(freeAgent) == false");
            Check(!SmartScoutHelper.ShouldRunEliteClubStage(new ScoutFilterCriteria { Role = "staff" }), "ShouldRunEliteClubStage(staff) == false");
            Check(!SmartScoutHelper.ShouldRunEliteClubStage(new ScoutFilterCriteria { Role = " STAFF " }), "ShouldRunEliteClubStage(STAFF trimmed) == false");

            // SelectProbeAnchors
            var playerAnchors = SmartScoutHelper.SelectProbeAnchors(new ScoutFilterCriteria { Role = "player" });
            var generalAnchors = SmartScoutHelper.SelectProbeAnchors(null);
            var staffAnchors = SmartScoutHelper.SelectProbeAnchors(new ScoutFilterCriteria { Role = "staff" });
            var staffUpperAnchors = SmartScoutHelper.SelectProbeAnchors(new ScoutFilterCriteria { Role = "STAFF" });

            Equal(15, playerAnchors.Length, "PlayerProbeAnchors count == 15");
            Equal(5000, playerAnchors[0], "PlayerProbeAnchors starts at 5000 (skips 0..4999 retired staff)");
            Equal(140000, playerAnchors[playerAnchors.Length - 1], "PlayerProbeAnchors ends at 140000");
            Check(playerAnchors.All(a => a >= 5000), "All PlayerProbeAnchors >= 5000");
            Check(generalAnchors.SequenceEqual(playerAnchors), "Null filter selects PlayerProbeAnchors");

            Equal(10, staffAnchors.Length, "StaffProbeAnchors count == 10");
            Equal(0, staffAnchors[0], "StaffProbeAnchors starts at 0");
            Equal(34000, staffAnchors[staffAnchors.Length - 1], "StaffProbeAnchors ends at 34000");
            Check(staffUpperAnchors.SequenceEqual(staffAnchors), "Case-insensitive staff selects StaffProbeAnchors");

            // ComputeTargetScanRows
            Equal(1400, SmartScoutHelper.ComputeTargetScanRows(null), "ComputeTargetScanRows(null) == 1400");
            Equal(1400, SmartScoutHelper.ComputeTargetScanRows(new ScoutFilterCriteria { MinCa = 165, Role = "player" }), "ComputeTargetScanRows(superstar) == 1400");
            Equal(2000, SmartScoutHelper.ComputeTargetScanRows(new ScoutFilterCriteria { FreeAgentOnly = true }), "ComputeTargetScanRows(freeAgent) == 2000");
            Equal(2000, SmartScoutHelper.ComputeTargetScanRows(new ScoutFilterCriteria { ContractExpiringMonths = 6 }), "ComputeTargetScanRows(contractExpiring) == 2000");
            Equal(2000, SmartScoutHelper.ComputeTargetScanRows(new ScoutFilterCriteria { Role = "gk" }), "ComputeTargetScanRows(gk) == 2000");
            Equal(2000, SmartScoutHelper.ComputeTargetScanRows(new ScoutFilterCriteria
            {
                AttrFilters = new List<(string attr, int minVal, bool isPlayerAttr)> { ("AttributePace", 17, true) }
            }), "ComputeTargetScanRows(attrFilters) == 2000");

            // ResolveBandBucket
            Equal(0, SmartScoutHelper.ResolveBandBucket(1200, false), "Player bucket 1200 -> 0");
            Equal(5000, SmartScoutHelper.ResolveBandBucket(5000, false), "Player bucket 5000 -> 5000");
            Equal(58000, SmartScoutHelper.ResolveBandBucket(62000, false), "Player bucket 62000 -> 58000");
            Equal(140000, SmartScoutHelper.ResolveBandBucket(180000, false), "Player bucket 180000 -> 140000");
            Equal(0, SmartScoutHelper.ResolveBandBucket(200, true), "Staff bucket 200 -> 0");
            Equal(500, SmartScoutHelper.ResolveBandBucket(900, true), "Staff bucket 900 -> 500");
            Equal(34000, SmartScoutHelper.ResolveBandBucket(40000, true), "Staff bucket 40000 -> 34000");
        }

        private static void TestSmartScoutBuildScanIndices()
        {
            int safeUpper = RefKeyHelper.SafeScanUpperBound(EntityCategory.Person);

            // 1. Filters out dead anchors (ValidRows=0), negative, > safeUpperBound, and retired staff bands for players
            var probesMixed = new[]
            {
                new BandProbeStats { Anchor = -50, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 160 },
                new BandProbeStats { Anchor = 5000, Samples = 2, ValidRows = 2, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 16000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 1, MaxCa = 162 },
                new BandProbeStats { Anchor = 42000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 155 },
                new BandProbeStats { Anchor = 58000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 158 },
                new BandProbeStats { Anchor = 82000, Samples = 2, ValidRows = 0, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 95000, Samples = 2, ValidRows = 0, ActivePlayers = 0, AgeMatches = 0, MaxCa = 0 },
                new BandProbeStats { Anchor = 250000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 180 }
            };
            var resMixed = SmartScoutHelper.BuildSmartScanIndices(
                probesMixed, new ScoutFilterCriteria { Role = "player" }, 300, safeUpper);
            Equal(300, resMixed.Count, "SmartScan mixed returns 300 indices");
            Equal(300, resMixed.Distinct().Count(), "SmartScan mixed deduplicated");
            Check(resMixed.All(x => x >= 0 && x <= safeUpper), "SmartScan mixed strictly within 0..safeUpperBound");
            Check(resMixed.All(x => x >= 16000 && x < 82000), "SmartScan mixed skips dead (82k+), negative, >safeUpper, and retired 5k band");

            // Round-robin interleaving: first 60 indices (1 wave) touch all 3 live bands (20 each)
            var wave0Buckets = new HashSet<int>(resMixed.Take(60).Select(x => SmartScoutHelper.ResolveBandBucket(x, false)));
            Equal(3, wave0Buckets.Count, "First wave (60 rows) round-robins across all 3 live bands");

            // 2. All dead anchors or degenerate args -> empty list
            var probesAllDead = new[]
            {
                new BandProbeStats { Anchor = 5000, Samples = 2, ValidRows = 0 },
                new BandProbeStats { Anchor = 16000, Samples = 2, ValidRows = 0 },
                new BandProbeStats { Anchor = 58000, Samples = 2, ValidRows = 0 }
            };
            Equal(0, SmartScoutHelper.BuildSmartScanIndices(probesAllDead, null, 400, safeUpper).Count, "All dead anchors -> empty");
            Equal(0, SmartScoutHelper.BuildSmartScanIndices(null, null, 400, safeUpper).Count, "Null probes -> empty");
            Equal(0, SmartScoutHelper.BuildSmartScanIndices(probesMixed, null, 0, safeUpper).Count, "targetCount=0 -> empty");
            Equal(0, SmartScoutHelper.BuildSmartScanIndices(probesMixed, null, 100, -1).Count, "safeUpperBound=-1 -> empty");

            // 3. Wonderkid filter (maxAge <= 23, minPa >= 155) heavily prioritizes young bands with AgeMatches
            var probesWonderkid = new[]
            {
                new BandProbeStats { Anchor = 16000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 0, MaxCa = 168 },
                new BandProbeStats { Anchor = 28000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 0, MaxCa = 162 },
                new BandProbeStats { Anchor = 50000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 152 },
                new BandProbeStats { Anchor = 58000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 160 },
                new BandProbeStats { Anchor = 66000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 148 }
            };
            var resWk = SmartScoutHelper.BuildSmartScanIndices(
                probesWonderkid,
                new ScoutFilterCriteria { MaxAge = 21, MinPa = 160, Role = "player" },
                400,
                safeUpper);
            Equal(400, resWk.Count, "Wonderkid scan count == 400");
            Equal(400, resWk.Distinct().Count(), "Wonderkid scan deduplicated");
            int wkYoungCount = resWk.Count(x => x >= 42000 && x <= 82000);
            Check(wkYoungCount >= 300, "Wonderkid prioritizes young bands (>75% in 42k..82k)", $"young={wkYoungCount}/400");
            Equal(58000, SmartScoutHelper.ResolveBandBucket(resWk[0], false), "Highest-CA young band (58000) leads wonderkid scan");

            // 4. High-gap filter (minGap >= 15) also prioritizes young bands
            var resGap = SmartScoutHelper.BuildSmartScanIndices(
                probesWonderkid,
                new ScoutFilterCriteria { MinGap = 20, Role = "player" },
                300,
                safeUpper);
            int gapYoungCount = resGap.Count(x => x >= 42000 && x <= 82000);
            Check(gapYoungCount >= 220, "MinGap>=15 prioritizes young bands with AgeMatches", $"young={gapYoungCount}/300");

            // 5. Superstar filter (minCa >= 145) prioritizes high-CA bands
            var probesSuperstar = new[]
            {
                new BandProbeStats { Anchor = 16000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 176 },
                new BandProbeStats { Anchor = 28000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 158 },
                new BandProbeStats { Anchor = 74000, Samples = 2, ValidRows = 2, ActivePlayers = 2, AgeMatches = 2, MaxCa = 102 }
            };
            var resStar = SmartScoutHelper.BuildSmartScanIndices(
                probesSuperstar,
                new ScoutFilterCriteria { MinCa = 165, Role = "player" },
                300,
                safeUpper);
            Equal(300, resStar.Count, "Superstar scan count == 300");
            Equal(16000, SmartScoutHelper.ResolveBandBucket(resStar[0], false), "Highest-CA band (16000) starts superstar scan");
            int starHighBand = resStar.Count(x => x >= 16000 && x < 28000);
            int starLowBand = resStar.Count(x => x >= 74000);
            Check(starHighBand > starLowBand + 20, "Superstar allocates more indices to MaxCa=176 band than MaxCa=102 band", $"high={starHighBand}, low={starLowBand}");

            // 6. Staff filter (role="staff") prioritizes high (ValidRows - ActivePlayers) and lower anchors
            var probesStaff = new[]
            {
                new BandProbeStats { Anchor = 0, Samples = 2, ValidRows = 2, ActivePlayers = 0, MaxCa = 165 },
                new BandProbeStats { Anchor = 1200, Samples = 2, ValidRows = 2, ActivePlayers = 0, MaxCa = 150 },
                new BandProbeStats { Anchor = 7500, Samples = 2, ValidRows = 2, ActivePlayers = 1, MaxCa = 130 },
                new BandProbeStats { Anchor = 16000, Samples = 2, ValidRows = 2, ActivePlayers = 2, MaxCa = 140 },
                new BandProbeStats { Anchor = 34000, Samples = 2, ValidRows = 0, ActivePlayers = 0, MaxCa = 0 }
            };
            var resStaff = SmartScoutHelper.BuildSmartScanIndices(
                probesStaff,
                new ScoutFilterCriteria { Role = "staff" },
                240,
                safeUpper);
            Equal(240, resStaff.Count, "Staff scan count == 240");
            Equal(240, resStaff.Distinct().Count(), "Staff scan deduplicated");
            Check(resStaff.All(x => x >= 0 && x < 16000), "Staff scan skips pure-player (16k) and dead (34k) bands");
            Equal(0, resStaff[0], "Staff scan starts at top lower staff anchor 0");
            int lowStaffCount = resStaff.Count(x => x < 4500);
            int midStaffCount = resStaff.Count(x => x >= 4500);
            Check(lowStaffCount > midStaffCount, "Staff scan prioritizes lower top-staff bands (0..4499)", $"low={lowStaffCount}, mid={midStaffCount}");

            // 7. Respects tight safeUpperBound, merges duplicate anchors, and is 100% deterministic
            var probesNearCap = new[]
            {
                new BandProbeStats { Anchor = 239990, Samples = 1, ValidRows = 1, ActivePlayers = 1, AgeMatches = 1, MaxCa = 150 },
                new BandProbeStats { Anchor = 239990, Samples = 1, ValidRows = 1, ActivePlayers = 1, AgeMatches = 1, MaxCa = 168 }
            };
            var resCap1 = SmartScoutHelper.BuildSmartScanIndices(probesNearCap, new ScoutFilterCriteria { Role = "player" }, 120, safeUpper);
            var resCap2 = SmartScoutHelper.BuildSmartScanIndices(probesNearCap, new ScoutFilterCriteria { Role = "player" }, 120, safeUpper);
            Equal(120, resCap1.Count, "Near safeUpperBound still yields 120 indices");
            Equal(120, resCap1.Distinct().Count(), "Near safeUpperBound deduplicated");
            Check(resCap1.All(x => x >= 0 && x <= safeUpper), "Near safeUpperBound never exceeds 240000");
            Check(resCap1.SequenceEqual(resCap2), "BuildSmartScanIndices is 100% deterministic");
        }

        private static void TestSmartScoutCompareResults()
        {
            var starHighCa = new SmartScoutHit { Uid = 10, Ca = 182, EffectivePa = 185, Age = 27, Reputation = 9200 };
            var starMidCa = new SmartScoutHit { Uid = 20, Ca = 168, EffectivePa = 194, Age = 20, Reputation = 8600 };
            var tieCaHigherPa = new SmartScoutHit { Uid = 30, Ca = 175, EffectivePa = 188, Age = 24, Reputation = 8000 };
            var tieCaLowerPa = new SmartScoutHit { Uid = 40, Ca = 175, EffectivePa = 178, Age = 24, Reputation = 9500 };
            var tieRepHigher = new SmartScoutHit { Uid = 50, Ca = 170, EffectivePa = 180, Age = 25, Reputation = 9000 };
            var tieRepLower = new SmartScoutHit { Uid = 45, Ca = 170, EffectivePa = 180, Age = 25, Reputation = 8500 };
            var tieUidLower = new SmartScoutHit { Uid = 100, Ca = 170, EffectivePa = 180, Age = 25, Reputation = 8500 };
            var tieUidHigher = new SmartScoutHit { Uid = 200, Ca = 170, EffectivePa = 180, Age = 25, Reputation = 8500 };

            // Superstar / default: Ca DESC, EffectivePa DESC, Reputation DESC, Uid ASC
            var superstarFilter = new ScoutFilterCriteria { MinCa = 165, Role = "player" };
            Check(SmartScoutHelper.CompareScoutResults(starHighCa, starMidCa, superstarFilter) < 0, "Superstar sorts higher CA ahead of higher PA");
            Check(SmartScoutHelper.CompareScoutResults(tieCaHigherPa, tieCaLowerPa, superstarFilter) < 0, "Superstar breaks CA tie by EffectivePa DESC");
            Check(SmartScoutHelper.CompareScoutResults(tieRepHigher, tieRepLower, superstarFilter) < 0, "Superstar breaks CA+PA tie by Reputation DESC");
            Check(SmartScoutHelper.CompareScoutResults(tieUidLower, tieUidHigher, superstarFilter) < 0, "Superstar breaks full tie by Uid ASC");

            // Wonderkid (maxAge <= 22): EffectivePa DESC, Ca DESC, Age ASC, Reputation DESC, Uid ASC
            var wonderkidFilter = new ScoutFilterCriteria { MaxAge = 21, MinPa = 160, Role = "player" };
            var wkHighPa = new SmartScoutHit { Uid = 101, Ca = 142, EffectivePa = 192, Age = 18, Reputation = 7000 };
            var wkHighCa = new SmartScoutHit { Uid = 102, Ca = 168, EffectivePa = 180, Age = 21, Reputation = 8900 };
            var wkTiePaHighCa = new SmartScoutHit { Uid = 103, Ca = 155, EffectivePa = 185, Age = 20, Reputation = 7500 };
            var wkTiePaLowCa = new SmartScoutHit { Uid = 104, Ca = 145, EffectivePa = 185, Age = 17, Reputation = 7500 };
            var wkYounger = new SmartScoutHit { Uid = 105, Ca = 150, EffectivePa = 185, Age = 17, Reputation = 7000 };
            var wkOlder = new SmartScoutHit { Uid = 106, Ca = 150, EffectivePa = 185, Age = 20, Reputation = 8500 };
            var wkRepHi = new SmartScoutHit { Uid = 108, Ca = 150, EffectivePa = 185, Age = 18, Reputation = 8200 };
            var wkRepLo = new SmartScoutHit { Uid = 107, Ca = 150, EffectivePa = 185, Age = 18, Reputation = 7200 };

            Check(SmartScoutHelper.CompareScoutResults(wkHighPa, wkHighCa, wonderkidFilter) < 0, "Wonderkid sorts higher EffectivePa ahead of higher CA");
            Check(SmartScoutHelper.CompareScoutResults(wkTiePaHighCa, wkTiePaLowCa, wonderkidFilter) < 0, "Wonderkid breaks EffectivePa tie by Ca DESC");
            Check(SmartScoutHelper.CompareScoutResults(wkYounger, wkOlder, wonderkidFilter) < 0, "Wonderkid breaks PA+CA tie by Age ASC");
            Check(SmartScoutHelper.CompareScoutResults(wkRepHi, wkRepLo, wonderkidFilter) < 0, "Wonderkid breaks PA+CA+Age tie by Reputation DESC");

            // MinGap > 0 also sorts by EffectivePa DESC first
            var gapFilter = new ScoutFilterCriteria { MinGap = 15 };
            Check(SmartScoutHelper.CompareScoutResults(wkHighPa, wkHighCa, gapFilter) < 0, "MinGap>0 sorts higher EffectivePa ahead of higher CA");
            Check(SmartScoutHelper.CompareScoutResults(wkYounger, wkOlder, gapFilter) < 0, "MinGap>0 breaks PA+CA tie by Age ASC");

            // Null safety
            Equal(0, SmartScoutHelper.CompareScoutResults(null, null, null), "CompareScoutResults(null, null) == 0");
            Check(SmartScoutHelper.CompareScoutResults(starHighCa, null, null) < 0, "Non-null sorts before null");
            Check(SmartScoutHelper.CompareScoutResults(null, starHighCa, null) > 0, "Null sorts after non-null");
        }

        private static void TestParseScoutFilterCriteria()
        {
            var qs = new NameValueCollection
            {
                ["query"] = "Bellingham",
                ["minCa"] = "165",
                ["maxAge"] = "22",
                ["minPa"] = "170",
                ["role"] = "player",
                ["freeAgent"] = "true",
                ["minGap"] = "15",
                ["contractExpiringMonths"] = "12",
                ["nationality"] = "England",
                ["gender"] = "Male",
                ["attrs"] = "AttributePace:16,AttributeFinishing:15"
            };
            Check(BridgeController.ParseScoutFilterCriteria(qs, out var f, out string err) && err == null && f != null, "ParseScoutFilterCriteria valid query succeeds");
            Equal("Bellingham", f.Query, "Parsed Query");
            Equal(165L, f.MinCa.Value, "Parsed MinCa");
            Equal(22L, f.MaxAge.Value, "Parsed MaxAge");
            Equal(170L, f.MinPa.Value, "Parsed MinPa");
            Equal("player", f.Role, "Parsed Role");
            Equal(true, f.FreeAgentOnly, "Parsed FreeAgentOnly");
            Equal(15L, f.MinGap.Value, "Parsed MinGap");
            Equal(12, f.ContractExpiringMonths.Value, "Parsed ContractExpiringMonths");
            Equal("England", f.Nationality, "Parsed Nationality");
            Equal("male", f.Gender, "Parsed Gender lowercase");
            Equal(2, f.AttrFilters.Count, "Parsed AttrFilters count == 2");

            var badQs = new NameValueCollection { ["attrs"] = "NotARealAttr:15" };
            Check(!BridgeController.ParseScoutFilterCriteria(badQs, out _, out string badErr) && !string.IsNullOrEmpty(badErr), "ParseScoutFilterCriteria rejects invalid attrs");
        }

        private static void TestPositionTokenExtractionAndScoutPositionMatching()
        {
            // Multi-clause slash/space separated positions must not drop clauses after ')'
            var amSt = SimilarityHelper.ExtractPositionTokens("AM (RL) / ST (C)");
            Check(amSt.Contains("AML") && amSt.Contains("AMR") && amSt.Contains("ST") && amSt.Count == 3,
                "ExtractPositionTokens('AM (RL) / ST (C)') keeps AML, AMR, ST");

            var dcDm = SimilarityHelper.ExtractPositionTokens("D (C) / DM");
            Check(dcDm.Contains("DC") && dcDm.Contains("DM") && dcDm.Count == 2,
                "ExtractPositionTokens('D (C) / DM') keeps DC and DM");

            var dWb = SimilarityHelper.ExtractPositionTokens("D (RL) / WB (R)");
            Check(dWb.Contains("DL") && dWb.Contains("DR") && dWb.Contains("WBR") && !dWb.Contains("WBL"),
                "ExtractPositionTokens('D (RL) / WB (R)') keeps DL, DR, WBR without WBL");

            // D/WB (RLC) must NEVER emit invalid 'WBC' (which breaks RamTurboScanner.TryCompilePositionMask)
            var dWbRlc = SimilarityHelper.ExtractPositionTokens("D/WB (RLC)");
            Check(dWbRlc.Contains("DL") && dWbRlc.Contains("DC") && dWbRlc.Contains("DR")
                  && dWbRlc.Contains("WBL") && dWbRlc.Contains("WBR") && !dWbRlc.Contains("WBC"),
                "ExtractPositionTokens('D/WB (RLC)') emits DL/DC/DR/WBL/WBR and never WBC");

            // Aliases: CDM -> DM, FW -> ST, LIB -> SW
            var aliases = SimilarityHelper.ExtractPositionTokens("CDM, FW, LIB, LWB, RWB, CB, LW, RW, CAM");
            Check(aliases.Contains("DM") && aliases.Contains("ST") && aliases.Contains("SW")
                  && aliases.Contains("WBL") && aliases.Contains("WBR") && aliases.Contains("DC")
                  && aliases.Contains("AML") && aliases.Contains("AMR") && aliases.Contains("AMC"),
                "ExtractPositionTokens maps CDM/FW/LIB/LWB/RWB/CB/LW/RW/CAM aliases");

            // Vietnamese FM27 localized PositionCombinedString
            var vnCb = SimilarityHelper.ExtractPositionTokens("HV (G)");
            Check(vnCb.Contains("DC") && vnCb.Count == 1, "ExtractPositionTokens('HV (G)') -> DC");

            var vnWb = SimilarityHelper.ExtractPositionTokens("HVC (T)");
            Check(vnWb.Contains("WBL") && vnWb.Count == 1, "ExtractPositionTokens('HVC (T)') -> WBL");

            var vnAmSt = SimilarityHelper.ExtractPositionTokens("TVTC (TP) / TĐ (G)");
            Check(vnAmSt.Contains("AML") && vnAmSt.Contains("AMR") && vnAmSt.Contains("ST") && vnAmSt.Count == 3,
                "ExtractPositionTokens('TVTC (TP) / TĐ (G)') -> AML, AMR, ST");

            var vnDmGk = SimilarityHelper.ExtractPositionTokens("TM, TVPN, HV/HVC (P)");
            Check(vnDmGk.Contains("GK") && vnDmGk.Contains("DM") && vnDmGk.Contains("DR") && vnDmGk.Contains("WBR"),
                "ExtractPositionTokens handles TM, TVPN, HV/HVC (P)");

            // MatchesPerson Stage 2 position matching (English + Vietnamese + composite + zone)
            var fDc = new ScoutFilterCriteria { Position = "DC" };
            Check(ScoutFilterHelper.MatchesPerson(fDc, 1, 1001, "Test CB", 150, 165, 22, "D (C)", "England", true, false, false, false),
                "MatchesPerson DC matches 'D (C)'");
            Check(ScoutFilterHelper.MatchesPerson(fDc, 2, 1002, "Test Multi CB", 150, 165, 22, "D/WB (RLC)", "England", true, false, false, false),
                "MatchesPerson DC matches 'D/WB (RLC)'");
            Check(ScoutFilterHelper.MatchesPerson(fDc, 3, 1003, "Test VN CB", 150, 165, 22, "HV (G)", "Vietnam", true, false, false, false),
                "MatchesPerson DC matches Vietnamese 'HV (G)'");
            Check(!ScoutFilterHelper.MatchesPerson(fDc, 4, 1004, "Test ST", 150, 165, 22, "ST (C)", "England", true, false, false, false),
                "MatchesPerson DC rejects 'ST (C)'");

            var fSt = new ScoutFilterCriteria { Position = "ST" };
            Check(ScoutFilterHelper.MatchesPerson(fSt, 5, 1005, "Test Winger ST", 150, 165, 22, "AM (RL) / ST (C)", "Brazil", true, false, false, false),
                "MatchesPerson ST matches 'AM (RL) / ST (C)'");
            Check(ScoutFilterHelper.MatchesPerson(fSt, 6, 1006, "Test VN ST", 150, 165, 22, "TĐ (G)", "Vietnam", true, false, false, false),
                "MatchesPerson ST matches Vietnamese 'TĐ (G)'");

            var fDm = new ScoutFilterCriteria { Position = "CDM" };
            Check(ScoutFilterHelper.MatchesPerson(fDm, 7, 1007, "Test CB DM", 150, 165, 22, "D (C) / DM", "Spain", true, false, false, false),
                "MatchesPerson CDM matches 'D (C) / DM'");

            var fSw = new ScoutFilterCriteria { Position = "SW" };
            Check(ScoutFilterHelper.MatchesPerson(fSw, 8, 1008, "Test Libero", 150, 165, 22, "LIB", "Italy", true, false, false, false),
                "MatchesPerson SW matches 'LIB'");

            var fGkRole = new ScoutFilterCriteria { Role = "gk" };
            Check(ScoutFilterHelper.MatchesPerson(fGkRole, 9, 1009, "Test VN GK", 140, 155, 21, "Thủ môn", "Vietnam", true, false, false, false),
                "MatchesPerson role=gk matches Vietnamese 'Thủ môn'");
        }

        private static void TestFinanceEditorTableClassification()
        {
            // English Sponsors
            Equal(FinanceTableKind.Sponsor, FinanceEditorTableHelper.ClassifyTable("Finances > Income", "Sponsorships", null), "Classify English Sponsorships");
            Equal(FinanceTableKind.Sponsor, FinanceEditorTableHelper.ClassifyTable("Finances", "Sponsors", new[] { "Sponsor", "Type", "Annual Amount", "End Date" }), "Classify English Sponsors with cols");
            Equal(FinanceTableKind.Sponsor, FinanceEditorTableHelper.ClassifyTable("Finances", "Commercial Deals", null), "Classify Commercial Deals");
            Equal(FinanceTableKind.Sponsor, FinanceEditorTableHelper.ClassifyTable("Finances", "List", new[] { "Sponsor", "Category", "Per Season", "End Date" }), "Classify Sponsor via columns");

            // Vietnamese Sponsors
            Equal(FinanceTableKind.Sponsor, FinanceEditorTableHelper.ClassifyTable("Tài chính > Thu nhập", "Nhà tài trợ", null), "Classify VN Nhà tài trợ");
            Equal(FinanceTableKind.Sponsor, FinanceEditorTableHelper.ClassifyTable("Tài chính", "Hợp đồng tài trợ", null), "Classify VN Hợp đồng tài trợ");
            Equal(FinanceTableKind.Sponsor, FinanceEditorTableHelper.ClassifyTable("Tai chinh", "Tai tro", null), "Classify unaccented VN Tai tro");

            // English Transfer Clauses
            Equal(FinanceTableKind.Clause, FinanceEditorTableHelper.ClassifyTable("Finances", "Transfer Clauses", null), "Classify English Transfer Clauses");
            Equal(FinanceTableKind.Clause, FinanceEditorTableHelper.ClassifyTable("Transfers", "Sell-On Clauses", null), "Classify Sell-On Clauses");
            Equal(FinanceTableKind.Clause, FinanceEditorTableHelper.ClassifyTable("Finances", "Contingent Fees", null), "Classify Contingent Fees");
            Equal(FinanceTableKind.Clause, FinanceEditorTableHelper.ClassifyTable("Finances", "Buy-Back Clauses", null), "Classify Buy-Back Clauses");
            Equal(FinanceTableKind.Clause, FinanceEditorTableHelper.ClassifyTable("Finances", "Deals", new[] { "Player", "Other Club", "Clause Type", "Percentage", "Buyout Value" }), "Classify Clause via columns");

            // Vietnamese Transfer Clauses
            Equal(FinanceTableKind.Clause, FinanceEditorTableHelper.ClassifyTable("Tài chính", "Điều khoản chuyển nhượng", null), "Classify VN Điều khoản chuyển nhượng");
            Equal(FinanceTableKind.Clause, FinanceEditorTableHelper.ClassifyTable("Chuyển nhượng", "Phí phụ & Bán lại", null), "Classify VN Phí phụ & Bán lại");

            // English Debts & Loans
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Finances", "Debts and Loans", null), "Classify Debts and Loans");
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Finances > Debts", "Bank Loans", null), "Classify Bank Loans");
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Finances", "Transfer Debt", null), "Classify Transfer Debt as Debt (not Clause)");
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Finances", "Loans", new[] { "Type", "Source", "Remaining", "Monthly Payment", "Interest Rate", "End Date" }), "Classify Finance Loans as Debt");
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Finances", "List", new[] { "Type", "Lender", "Remaining Debt", "Monthly Repayment", "Interest Rate" }), "Classify Debt via columns");

            // Vietnamese Debts & Loans
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Tài chính", "Nợ & Khoản vay", null), "Classify VN Nợ & Khoản vay");
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Tài chính", "Khoản nợ", null), "Classify VN Khoản nợ");
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Tài chính", "Khoản vay", null), "Classify VN Khoản vay");
            Equal(FinanceTableKind.Debt, FinanceEditorTableHelper.ClassifyTable("Tài chính", "Nợ", null), "Classify VN bare Nợ");

            // Non-finance & ambiguous tables MUST be rejected
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Club > Kits", "Home Kit", new[] { "Part", "Style", "Colour" }), "Reject Kit table");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Relations", "Affiliated Clubs", new[] { "Club", "Type", "Annual Fee" }), "Reject Affiliated Clubs even with Annual Fee");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Relations", "Club Rivals", new[] { "Club", "Reason" }), "Reject Club Rivals");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("History", "Honours", new[] { "Competition", "Year" }), "Reject Honours (must not match VN 'no')");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Club Details", "Notes", new[] { "Title", "Notes" }), "Reject Notes (must not match VN 'no')");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Squad", "Players Out on Loan", new[] { "Player", "Club", "End Date" }), "Reject Players Out on Loan");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Squad", "Loans", new[] { "Player", "Club", "Position", "Wage Contribution" }), "Reject player Loans table");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Finances", "Loans", new[] { "Player", "Club", "Position", "Wage Contribution" }), "Reject player Loans table even under Finances path");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Club > Personnel", "Club Legends", new[] { "Person", "Role" }), "Reject Club Legends");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("Club > Details", "Club Records", new[] { "Record", "Holder", "Date" }), "Reject Club Records");
            Equal(FinanceTableKind.Unknown, FinanceEditorTableHelper.ClassifyTable("", "", null), "Reject empty table");

            // Candidate pre-filter & section filter
            Check(FinanceEditorTableHelper.CouldBeFinanceTableCandidate("Finances", "Items"), "Generic table under Finances is candidate");
            Check(!FinanceEditorTableHelper.CouldBeFinanceTableCandidate("Relations", "Affiliated Clubs"), "Affiliated Clubs skipped as candidate");
            Check(!FinanceEditorTableHelper.CouldBeFinanceTableCandidate("Squad", "Players Out on Loan"), "Players Out on Loan skipped as candidate");
            Check(FinanceEditorTableHelper.IsDefinitelyNonFinanceSection("Club > Relations", "Rivals"), "Rivals section marked non-finance");
            Check(!FinanceEditorTableHelper.IsDefinitelyNonFinanceSection("Club", "Finances"), "Finances section not skipped");
        }

        private static void TestFinanceEditorValueParsers()
        {
            // Currency parsing
            Equal(900_000_000L, FinanceEditorTableHelper.ParseMoneyAmount("£900M"), "Parse £900M");
            Equal(15_500L, FinanceEditorTableHelper.ParseMoneyAmount("€15.5K"), "Parse €15.5K");
            Equal(15_500L, FinanceEditorTableHelper.ParseMoneyAmount("€15,5K"), "Parse €15,5K EU comma");
            Equal(2_500_000L, FinanceEditorTableHelper.ParseMoneyAmount("$2,500,000"), "Parse $2,500,000");
            Equal(1_250_000_000L, FinanceEditorTableHelper.ParseMoneyAmount("£1.25B"), "Parse £1.25B");
            Equal(90_000_000L, FinanceEditorTableHelper.ParseMoneyAmount("£90,000,000 / year"), "Parse £90,000,000 / year");
            Equal(2_100_000L, FinanceEditorTableHelper.ParseMoneyAmount("£2.1M p/m"), "Parse £2.1M p/m");
            Equal(900_000_000L, FinanceEditorTableHelper.ParseMoneyAmount("900000000"), "Parse raw 900000000");
            Equal(500_000L, FinanceEditorTableHelper.ParseMoneyAmount("After 20 apps: £500K"), "Parse currency-anchored £500K inside text");

            // Malformed, zero, negative, percentage, date, prose -> 0
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("£0"), "Zero £0 -> 0");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("0"), "Zero 0 -> 0");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("-£500"), "Negative -£500 -> 0");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("($500)"), "Accounting negative ($500) -> 0");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("20%"), "Percentage 20% rejected as money");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("30/06/2035"), "DMY date rejected as money");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("2035-06-30"), "ISO date rejected as money");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("After 20 League Appearances"), "Prose without currency rejected as money");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("15 months"), "15 months rejected (must not match M suffix)");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("N/A"), "N/A -> 0");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount("abc"), "Malformed abc -> 0");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount(""), "Empty -> 0");
            Equal(0L, FinanceEditorTableHelper.ParseMoneyAmount(null), "Null -> 0");

            // Percentage parsing
            Equal(20.0, FinanceEditorTableHelper.ParsePercentage("20%"), "Parse 20%");
            Equal(20.5, FinanceEditorTableHelper.ParsePercentage("20.5%"), "Parse 20.5%");
            Equal(4.5, FinanceEditorTableHelper.ParsePercentage("4,5%"), "Parse 4,5%");
            Equal(4.5, FinanceEditorTableHelper.ParsePercentage("4.5"), "Parse bare 4.5");
            Equal(15.0, FinanceEditorTableHelper.ParsePercentage("After 20 apps, 15% of next sale"), "Parse %-anchored 15% not 20");
            Equal(0.0, FinanceEditorTableHelper.ParsePercentage("0%"), "Zero 0% -> 0");
            Equal(0.0, FinanceEditorTableHelper.ParsePercentage("-5%"), "Negative -5% -> 0");
            Equal(0.0, FinanceEditorTableHelper.ParsePercentage("150%"), "Out-of-range 150% -> 0");
            Equal(0.0, FinanceEditorTableHelper.ParsePercentage("£900M"), "Currency £900M rejected as percentage");
            Equal(0.0, FinanceEditorTableHelper.ParsePercentage("30/06/2035"), "Date rejected as percentage");

            // Date parsing
            Equal("2035-06-30", FinanceEditorTableHelper.ParseDate("30/06/2035"), "Parse DMY 30/06/2035");
            Equal("2035-06-30", FinanceEditorTableHelper.ParseDate("2035-06-30"), "Parse ISO 2035-06-30");
            Equal("2035-06-30", FinanceEditorTableHelper.ParseDate("30 Jun 2035"), "Parse textual 30 Jun 2035");
            Equal("", FinanceEditorTableHelper.ParseDate("1900-01-02"), "Reject FM sentinel 1900-01-02");
            Equal("", FinanceEditorTableHelper.ParseDate("1946-05-14"), "Reject FM sentinel 1946-05-14");
            Equal("", FinanceEditorTableHelper.ParseDate("None"), "Reject None date");
            Equal("", FinanceEditorTableHelper.ParseDate("-"), "Reject dash date");

            // BuildRowDictionary
            var dict = FinanceEditorTableHelper.BuildRowDictionary(
                new[] { "Sponsor", "Field", "Annual Amount", "End Date" },
                new[] { ("Col0", "Adidas"), ("Type", "Main Kit Sponsor"), ("Value", "£900M"), ("End", "30/06/2035") });
            Equal("Adidas", dict["Sponsor"], "BuildRowDictionary uses column header");
            Equal("Main Kit Sponsor", dict["Type"], "BuildRowDictionary replaces generic 'Field' with cellName");
            Equal("£900M", dict["Annual Amount"], "BuildRowDictionary maps index 2");
            Equal("30/06/2035", dict["End Date"], "BuildRowDictionary maps index 3");
        }

        private static void TestFinanceEditorSponsorParsing()
        {
            // Adidas £900M kit sponsor deal
            var adidasRow = new Dictionary<string, string>
            {
                ["Sponsor"] = "Adidas",
                ["Type"] = "Main Kit Sponsor",
                ["Annual Amount"] = "£900M",
                ["End Date"] = "30/06/2035"
            };
            var adidas = FinanceEditorTableHelper.ParseSponsorRow(adidasRow);
            Check(adidas != null, "Adidas sponsor row parsed");
            Equal("Adidas", adidas.Name, "Adidas name");
            Equal("Main Kit Sponsor", adidas.Category, "Adidas category");
            Equal(900_000_000L, adidas.AnnualAmount, "Adidas £900M annual amount");
            Equal("2035-06-30", adidas.EndDate, "Adidas normalized end date");

            // Annual Amount preferred over Total Value
            var splitValueRow = new Dictionary<string, string>
            {
                ["Sponsor Name"] = "Adidas",
                ["Category"] = "Kit Sponsor",
                ["Total Value"] = "£900M",
                ["Annual Amount"] = "£90M",
                ["Start Date"] = "01/07/2025",
                ["End Date"] = "2035-06-30"
            };
            var split = FinanceEditorTableHelper.ParseSponsorRow(splitValueRow);
            Check(split != null, "Split-value sponsor parsed");
            Equal(90_000_000L, split.AnnualAmount, "Prefers Annual Amount (£90M) over Total Value (£900M)");
            Equal("2035-06-30", split.EndDate, "Ignores Start Date and picks End Date");

            // Vietnamese sponsor columns
            var vnRow = new Dictionary<string, string>
            {
                ["Nhà tài trợ"] = "Snapdragon",
                ["Loại"] = "Áo đấu chính",
                ["Giá trị hàng năm"] = "€60M",
                ["Hết hạn"] = "30/06/2029"
            };
            var vn = FinanceEditorTableHelper.ParseSponsorRow(vnRow);
            Check(vn != null, "Vietnamese sponsor row parsed");
            Equal("Snapdragon", vn.Name, "VN sponsor name");
            Equal("Áo đấu chính", vn.Category, "VN sponsor category");
            Equal(60_000_000L, vn.AnnualAmount, "VN sponsor amount");
            Equal("2029-06-30", vn.EndDate, "VN sponsor end date");

            // Row-name fallback with embedded currency & inferred category
            var fallback = FinanceEditorTableHelper.ParseSponsorRow(
                new Dictionary<string, string>(),
                rowName: "Old Trafford Stadium Naming",
                rowString: "Old Trafford Stadium Naming (£25M)");
            Check(fallback != null, "Fallback sponsor parsed from rowName/rowString");
            Equal(25_000_000L, fallback.AnnualAmount, "Embedded currency £25M extracted");
            Equal("Stadium Sponsor", fallback.Category, "Inferred Stadium Sponsor category");

            // Empty / zero / malformed sponsor rows rejected
            Check(FinanceEditorTableHelper.ParseSponsorRow(new Dictionary<string, string>()) == null, "Empty sponsor row -> null");
            Check(FinanceEditorTableHelper.ParseSponsorRow(new Dictionary<string, string>
            {
                ["Sponsor"] = "-",
                ["Amount"] = "£0",
                ["End Date"] = "None"
            }) == null, "Placeholder/zero sponsor row -> null");
        }

        private static void TestFinanceEditorClauseParsing()
        {
            // 1. Luke Shaw sell-on % (outgoing owed to Selling Club Southampton + buyout)
            var shawRow = new Dictionary<string, string>
            {
                ["Player"] = "Luke Shaw",
                ["Selling Club"] = "Southampton",
                ["Clause Type"] = "Percentage of Next Sale",
                ["Percentage"] = "20%",
                ["Buyout Value"] = "£5M"
            };
            var shaw = FinanceEditorTableHelper.ParseClauseRow(shawRow, 0, playerRefKey: "p_db_1234");
            Check(shaw != null, "Luke Shaw clause parsed");
            Equal("Luke Shaw", shaw.PlayerName, "Luke Shaw playerName");
            Equal("p_db_1234", shaw.PlayerRefKey, "Luke Shaw playerRefKey preserved");
            Equal("Southampton", shaw.OtherClub, "Luke Shaw otherClub");
            Equal("Percentage of Next Sale", shaw.ClauseType, "Luke Shaw clauseType");
            Equal(20.0, shaw.Percentage, "Luke Shaw 20% sell-on");
            Equal(5_000_000L, shaw.BuyoutValue, "Luke Shaw £5M buyout value");
            Equal("outgoing", shaw.Direction, "Selling Club column implies outgoing direction");
            Equal("sell_on", FinanceEditorTableHelper.ClassifyClauseKind(shaw.ClauseType, shaw.Notes, shaw.Percentage), "Shaw classified as sell_on");

            // 2. Incoming sell-on with buyout (Buying Club)
            var greenwoodRow = new Dictionary<string, string>
            {
                ["Player"] = "Mason Greenwood",
                ["Buying Club"] = "Marseille",
                ["Clause"] = "Sell-On Percentage",
                ["Percentage"] = "50%",
                ["Sell Clause Value"] = "£12.5M"
            };
            var greenwood = FinanceEditorTableHelper.ParseClauseRow(greenwoodRow, 1, tableHint: "Transfer Clauses (In)");
            Check(greenwood != null, "Incoming sell-on clause parsed");
            Equal("incoming", greenwood.Direction, "Buying Club / tableHint In -> incoming");
            Equal(50.0, greenwood.Percentage, "50% sell-on");
            Equal(12_500_000L, greenwood.BuyoutValue, "£12.5M sell clause buyout");

            // 3. Elyh Harrison contingent / appearance fee
            var harrisonRow = new Dictionary<string, string>
            {
                ["Player"] = "Elyh Harrison",
                ["Club"] = "Chester",
                ["Description"] = "After 20 League Appearances (Contingent Fee)",
                ["Fee"] = "£500K",
                ["Direction"] = "Incoming",
                ["Expiry Date"] = "30/06/2029",
                ["Notes"] = "Appearance milestone bonus"
            };
            var harrison = FinanceEditorTableHelper.ParseClauseRow(harrisonRow, 2);
            Check(harrison != null, "Elyh Harrison contingent clause parsed");
            Equal("Elyh Harrison", harrison.PlayerName, "Harrison playerName");
            Equal("Chester", harrison.OtherClub, "Harrison otherClub");
            Equal(500_000L, harrison.Amount, "Harrison £500K contingent fee");
            Equal("incoming", harrison.Direction, "Harrison incoming direction");
            Equal("2029-06-30", harrison.ExpiryDate, "Harrison expiry ISO");
            Equal("contingent", FinanceEditorTableHelper.ClassifyClauseKind(harrison.ClauseType, harrison.Notes, harrison.Percentage), "Harrison classified as contingent");

            // 4. Buy-back clause
            var carrerasRow = new Dictionary<string, string>
            {
                ["Player"] = "Álvaro Carreras",
                ["Other Club"] = "Benfica",
                ["Clause Type"] = "Buy-Back Clause",
                ["Buy-Back Price"] = "€18M",
                ["End Date"] = "2027-06-30"
            };
            var carreras = FinanceEditorTableHelper.ParseClauseRow(carrerasRow, 3);
            Check(carreras != null, "Buy-back clause parsed");
            Equal("Álvaro Carreras", carreras.PlayerName, "Carreras playerName");
            Equal("Benfica", carreras.OtherClub, "Carreras otherClub");
            Equal(18_000_000L, carreras.Amount, "Carreras €18M buy-back price");
            Equal(0L, carreras.BuyoutValue, "Buy-Back Price maps to Amount not BuyoutValue");
            Equal("incoming", carreras.Direction, "Buy-back defaults to incoming");
            Equal("2027-06-30", carreras.ExpiryDate, "Carreras end date");
            Equal("buy_back", FinanceEditorTableHelper.ClassifyClauseKind(carreras.ClauseType, carreras.Notes, carreras.Percentage), "Carreras classified as buy_back");

            // 5. Table hint direction detection & no false positive on "Buyout" or "Southampton"
            Equal("outgoing", FinanceEditorTableHelper.NormalizeClauseDirection("", "Transfer Clauses (Out)", "", "", ""), "Table hint (Out) -> outgoing");
            Equal("incoming", FinanceEditorTableHelper.NormalizeClauseDirection("", "Transfer Clauses (In)", "", "", ""), "Table hint (In) -> incoming");
            Equal("incoming", FinanceEditorTableHelper.NormalizeClauseDirection("", "Buyout Clauses", "", "Buyout Option", "Southampton"), "Word 'Buyout'/'Southampton' does NOT falsely trigger outgoing");

            // 6. Prose without currency does not invent bogus £20 amount
            var proseOnly = FinanceEditorTableHelper.ParseClauseRow(new Dictionary<string, string>
            {
                ["Player"] = "Elyh Harrison",
                ["Clause Type"] = "After 20 League Appearances"
            }, 4);
            Check(proseOnly != null, "Prose-only clause parsed");
            Equal(0L, proseOnly.Amount, "Prose 'After 20 League Appearances' yields Amount == 0 (not 20)");

            // 7. Empty / malformed clause row -> null
            Check(FinanceEditorTableHelper.ParseClauseRow(new Dictionary<string, string>()) == null, "Empty clause row -> null");
            Check(FinanceEditorTableHelper.ParseClauseRow(new Dictionary<string, string>
            {
                ["Player"] = "None",
                ["Club"] = "-",
                ["Amount"] = "£0",
                ["Percentage"] = "0%"
            }) == null, "Placeholder/zero clause row -> null");
        }

        private static void TestFinanceEditorDebtParsingAndJson()
        {
            // 1. Standard English Bank Loan
            var bankRow = new Dictionary<string, string>
            {
                ["Type"] = "Bank Loan",
                ["Source"] = "Commercial Bank",
                ["Remaining"] = "£250M",
                ["Monthly Payment"] = "£2.1M",
                ["Interest Rate"] = "4.5%",
                ["End Date"] = "30/06/2032",
                ["Notes"] = "Refinanced \"revolving\" facility"
            };
            var bank = FinanceEditorTableHelper.ParseDebtRow(bankRow);
            Check(bank != null, "Bank loan row parsed");
            Equal("Bank Loan", bank.Type, "Bank loan type");
            Equal("Commercial Bank", bank.Source, "Bank loan source");
            Equal(250_000_000L, bank.RemainingAmount, "Bank loan remaining £250M");
            Equal(2_100_000L, bank.MonthlyPayment, "Bank loan monthly £2.1M");
            Equal(4.5, bank.InterestRate, "Bank loan 4.5% interest");
            Equal("2032-06-30", bank.EndDate, "Bank loan end date ISO");
            Equal("Refinanced \"revolving\" facility", bank.Notes, "Bank loan notes preserved");

            // 2. Vietnamese debt row
            var vnDebtRow = new Dictionary<string, string>
            {
                ["Loại nợ"] = "Vay ngân hàng",
                ["Nguồn"] = "Barclays",
                ["Dư nợ còn lại"] = "€120M",
                ["Trả hàng tháng"] = "€1.5M",
                ["Lãi suất"] = "3,75%",
                ["Ngày kết thúc"] = "2031-06-30"
            };
            var vnDebt = FinanceEditorTableHelper.ParseDebtRow(vnDebtRow);
            Check(vnDebt != null, "Vietnamese debt row parsed");
            Equal("Vay ngân hàng", vnDebt.Type, "VN debt type");
            Equal("Barclays", vnDebt.Source, "VN debt source");
            Equal(120_000_000L, vnDebt.RemainingAmount, "VN debt remaining €120M");
            Equal(1_500_000L, vnDebt.MonthlyPayment, "VN debt monthly €1.5M");
            Equal(3.75, vnDebt.InterestRate, "VN debt interest 3.75%");
            Equal("2031-06-30", vnDebt.EndDate, "VN debt end date");

            // 3. Director loan with 0% interest & no end date
            var dirRow = new Dictionary<string, string>
            {
                ["Type"] = "Director Loan",
                ["Source"] = "Chairman",
                ["Amount"] = "£40M",
                ["Monthly Payment"] = "£0",
                ["Interest Rate"] = "0%",
                ["End Date"] = "-"
            };
            var dir = FinanceEditorTableHelper.ParseDebtRow(dirRow);
            Check(dir != null, "Director loan parsed");
            Equal(40_000_000L, dir.RemainingAmount, "Director loan £40M");
            Equal(0L, dir.MonthlyPayment, "Director loan 0 monthly");
            Equal(0.0, dir.InterestRate, "Director loan 0% interest");
            Equal("", dir.EndDate, "Director loan empty end date");

            // 4. Empty / zero / placeholder debt rows -> null
            Check(FinanceEditorTableHelper.ParseDebtRow(new Dictionary<string, string>()) == null, "Empty debt row -> null");
            Check(FinanceEditorTableHelper.ParseDebtRow(new Dictionary<string, string>
            {
                ["Type"] = "-",
                ["Source"] = "None",
                ["Remaining"] = "£0",
                ["Monthly Payment"] = "N/A"
            }) == null, "Placeholder/zero debt row -> null");

            // 5. Fallback NetDebt calculation
            Equal(290_000_000L, FinanceEditorTableHelper.ComputeFallbackNetDebt(0L, new[] { bank, dir }), "NetDebt==0 sums positive debt remainingAmounts");
            Equal(180_000_000L, FinanceEditorTableHelper.ComputeFallbackNetDebt(180_000_000L, new[] { bank, dir }), "Existing non-zero NetDebt preserved");
            Equal(0L, FinanceEditorTableHelper.ComputeFallbackNetDebt(0L, new List<FinanceDebtItemData>()), "Empty debts leaves NetDebt == 0");

            // 6. Debts JSON serialization via MiniJson
            Equal("[]", FinanceEditorTableHelper.SerializeDebtsJson(null), "Null debts serializes to []");
            Equal("[]", FinanceEditorTableHelper.SerializeDebtsJson(new List<FinanceDebtItemData>()), "Empty debts serializes to []");
            string json = FinanceEditorTableHelper.SerializeDebtsJson(new[] { bank });
            Check(json.StartsWith("[{", StringComparison.Ordinal) && json.EndsWith("}]", StringComparison.Ordinal), "Debts JSON array brackets");
            Check(json.Contains("\"type\":\"Bank Loan\""), "Debts JSON contains type");
            Check(json.Contains("\"source\":\"Commercial Bank\""), "Debts JSON contains source");
            Check(json.Contains("\"remainingAmount\":250000000"), "Debts JSON contains remainingAmount");
            Check(json.Contains("\"monthlyPayment\":2100000"), "Debts JSON contains monthlyPayment");
            Check(json.Contains("\"interestRate\":4.5"), "Debts JSON contains interestRate");
            Check(json.Contains("\"endDate\":\"2032-06-30\""), "Debts JSON contains endDate");
            Check(json.Contains("\"notes\":\"Refinanced \\\"revolving\\\" facility\""), "Debts JSON escapes quotes in notes");
        }

        private static void TestFinanceEditorDeduplicationAndMerging()
        {
            // Sponsor dedupe & enrichment & descending sort
            var directSponsors = new List<FinanceSponsorItemData>
            {
                new FinanceSponsorItemData { Name = "Adidas", Category = "Tài trợ", AnnualAmount = 90_000_000, EndDate = "" }
            };
            var editorSponsors = new List<FinanceSponsorItemData>
            {
                new FinanceSponsorItemData { Name = "adidas", Category = "Main Kit Sponsor", AnnualAmount = 90_000_000, EndDate = "2035-06-30" },
                new FinanceSponsorItemData { Name = "Snapdragon", Category = "Shirt Sponsor", AnnualAmount = 60_000_000, EndDate = "2029-06-30" },
                new FinanceSponsorItemData { Name = "DXC Technology", Category = "Sleeve Sponsor", AnnualAmount = 20_000_000, EndDate = "2028-06-30" }
            };
            var mergedSponsors = FinanceEditorTableHelper.MergeSponsors(directSponsors, editorSponsors);
            Equal(3, mergedSponsors.Count, "Merged sponsors deduplicates Adidas");
            Equal("Adidas", mergedSponsors[0].Name, "Highest sponsor Adidas sorted first");
            Equal("Main Kit Sponsor", mergedSponsors[0].Category, "Adidas enriched with richer category");
            Equal("2035-06-30", mergedSponsors[0].EndDate, "Adidas enriched with endDate");
            Equal("Snapdragon", mergedSponsors[1].Name, "Second sponsor Snapdragon");
            Equal("DXC Technology", mergedSponsors[2].Name, "Third sponsor DXC");

            // Clause dedupe & enrichment
            var directClauses = new List<FinanceClauseItemData>
            {
                new FinanceClauseItemData
                {
                    Id = "c0",
                    PlayerName = "Luke Shaw",
                    OtherClub = "Southampton",
                    ClauseType = "Percentage of Next Sale",
                    Percentage = 20.0,
                    Direction = "outgoing"
                }
            };
            var editorClauses = new List<FinanceClauseItemData>
            {
                new FinanceClauseItemData
                {
                    Id = "ige_clause_0",
                    PlayerName = "Luke Shaw",
                    PlayerRefKey = "p_db_1234",
                    OtherClub = "Southampton",
                    ClauseType = "Percentage of Next Sale",
                    Percentage = 20.0,
                    BuyoutValue = 5_000_000,
                    Direction = "outgoing",
                    Notes = "20% profit"
                },
                new FinanceClauseItemData
                {
                    Id = "ige_clause_1",
                    PlayerName = "Elyh Harrison",
                    OtherClub = "Chester",
                    ClauseType = "Contingent Fee",
                    Amount = 500_000,
                    Direction = "incoming"
                }
            };
            var mergedClauses = FinanceEditorTableHelper.MergeClauses(directClauses, editorClauses);
            Equal(2, mergedClauses.Count, "Merged clauses deduplicates Luke Shaw");
            Equal(5_000_000L, mergedClauses[0].BuyoutValue, "Luke Shaw clause enriched with BuyoutValue");
            Equal("p_db_1234", mergedClauses[0].PlayerRefKey, "Luke Shaw clause enriched with PlayerRefKey");
            Equal("Elyh Harrison", mergedClauses[1].PlayerName, "Elyh Harrison clause preserved");

            // Debt dedupe & sort
            var editorDebts = new List<FinanceDebtItemData>
            {
                new FinanceDebtItemData { Type = "Director Loan", Source = "Chairman", RemainingAmount = 40_000_000, MonthlyPayment = 0, InterestRate = 0.0 },
                new FinanceDebtItemData { Type = "Bank Loan", Source = "Barclays", RemainingAmount = 250_000_000, MonthlyPayment = 2_100_000, InterestRate = 0.0, EndDate = "2032-06-30" },
                new FinanceDebtItemData { Type = "bank loan", Source = "Barclays", RemainingAmount = 250_000_000, MonthlyPayment = 2_100_000, InterestRate = 4.5, EndDate = "2032-06-30", Notes = "Senior facility" }
            };
            var mergedDebts = FinanceEditorTableHelper.MergeDebts(null, editorDebts);
            Equal(2, mergedDebts.Count, "Merged debts deduplicates Bank Loan");
            Equal("Bank Loan", mergedDebts[0].Type, "Largest debt sorted first");
            Equal(4.5, mergedDebts[0].InterestRate, "Bank Loan enriched with InterestRate");
            Equal("Senior facility", mergedDebts[0].Notes, "Bank Loan enriched with Notes");
            Equal("Director Loan", mergedDebts[1].Type, "Smaller debt sorted second");
        }

        private static void TestVietnameseLiveFm27FinanceAndFixtureFixes()
        {
            // 1. Tài chính > Thu nhập khác classified as Sponsor + annualized from Tổng Giá Trị
            Equal(
                FinanceTableKind.Sponsor,
                FinanceEditorTableHelper.ClassifyTable(
                    "Tài chính > Thu nhập khác",
                    "Thu nhập khác",
                    new[] { "Tổng Giá Trị", "Loại thu nhập", "Ngày bắt đầu", "Ngày kết thúc", "Gia hạn khoản thu", "Giá trị cố định" }),
                "VN Thu nhập khác classified as Sponsor");

            var kitRow = new Dictionary<string, string>
            {
                ["Tổng Giá Trị"] = "900000000",
                ["Loại thu nhập"] = "Nhà sản xuất trang phục thi đấu",
                ["Ngày bắt đầu"] = "2025-07-01",
                ["Ngày kết thúc"] = "2035-06-30",
                ["Gia hạn khoản thu"] = "true",
                ["Giá trị cố định"] = "false"
            };
            var kitSp = FinanceEditorTableHelper.ParseSponsorRow(kitRow);
            Check(kitSp != null, "VN Thu nhập khác kit row parsed");
            Equal("Nhà sản xuất trang phục thi đấu", kitSp.Name, "VN sponsor name from Loại thu nhập");
            Equal(90_000_000L, kitSp.AnnualAmount, "£900M over 10y annualized to £90M/yr");
            Equal("2035-06-30", kitSp.EndDate, "Kit sponsor endDate 2035-06-30");

            var mainRow = new Dictionary<string, string>
            {
                ["Tổng Giá Trị"] = "300000000",
                ["Loại thu nhập"] = "Tài trợ áo đấu",
                ["Ngày bắt đầu"] = "2024-07-01",
                ["Ngày kết thúc"] = "2029-06-30"
            };
            var mainSp = FinanceEditorTableHelper.ParseSponsorRow(mainRow);
            Equal(60_000_000L, mainSp.AnnualAmount, "£300M over 5y annualized to £60M/yr");

            // Sentinel 1900-01-01 date scrubbed & £0 stub sponsors dropped when real priced deals exist
            Equal("", FinanceEditorTableHelper.ParseDate("1900-01-01"), "Sentinel 1900-01-01 date returns empty");
            Equal(20_240_000L, FinanceEditorTableHelper.ExtractCurrencyAnchoredMoney("17 đối tác bổ sung của câu lạc bộ, với các thỏa thuận có tổng giá trị £20.24M mỗi mùa."), "Embedded £20.24M extracted");
            var stubDirect = new List<FinanceSponsorItemData>
            {
                new FinanceSponsorItemData { Name = "Trang phục chính", Category = "Tài trợ", AnnualAmount = 0, EndDate = "2029-06-30" },
                new FinanceSponsorItemData { Name = "17 đối tác bổ sung (£20.24M)", Category = "Tài trợ", AnnualAmount = 20_240_000, EndDate = "" }
            };
            var mergedSp = FinanceEditorTableHelper.MergeSponsors(stubDirect, new List<FinanceSponsorItemData> { kitSp, mainSp });
            Equal(3, mergedSp.Count, "MergeSponsors keeps priced deals and drops redundant £0 stub");
            Equal(90_000_000L, mergedSp[0].AnnualAmount, "Top sponsor £90M/yr first");

            // 2. Phí có điều kiện: reads Phí (859031), NOT Số tiền yêu cầu (60), captures Điều kiện & progress 53/60
            Equal(
                FinanceTableKind.Clause,
                FinanceEditorTableHelper.ClassifyTable(
                    "Các điều khoản chuyển nhượng > Phí có điều kiện",
                    "Phí có điều kiện",
                    new[] { "Cầu thủ", "Câu lạc bộ", "Điều kiện", "Phí", "Số tiền yêu cầu", "Số tiền đến nay" }),
                "VN Phí có điều kiện classified as Clause");

            var yoroRow = new Dictionary<string, string>
            {
                ["Cầu thủ"] = "Leny Yoro",
                ["Câu lạc bộ"] = "Lille",
                ["Điều kiện"] = "Sau khi đạt số trận tại giải VĐQG",
                ["Phí"] = "859031",
                ["Số tiền yêu cầu"] = "60",
                ["Số tiền đến nay"] = "53"
            };
            var yoroClause = FinanceEditorTableHelper.ParseClauseRow(yoroRow, 1);
            Check(yoroClause != null, "Leny Yoro contingent clause parsed");
            Equal("Leny Yoro", yoroClause.PlayerName, "Yoro player name");
            Equal("Lille", yoroClause.OtherClub, "Yoro other club Lille");
            Equal("Sau khi đạt số trận tại giải VĐQG", yoroClause.ClauseType, "ClauseType from Điều kiện");
            Equal(859_031L, yoroClause.Amount, "Clause amount from Phí (859031), not Số tiền yêu cầu (60)");
            Check(yoroClause.Notes.Contains("53/60"), "Milestone progress 53/60 captured in Notes");

            // Direction inference from active club roster
            var sellOnIn = FinanceEditorTableHelper.ParseClauseRow(new Dictionary<string, string>
            {
                ["Cầu thủ"] = "Tynan Thompson",
                ["Câu lạc bộ"] = "Tottenham",
                ["Tỷ lệ phần trăm"] = "20"
            }, 2);
            var sellOnOut = FinanceEditorTableHelper.ParseClauseRow(new Dictionary<string, string>
            {
                ["Cầu thủ"] = "Luke Shaw",
                ["Câu lạc bộ"] = "Southampton",
                ["Tỷ lệ phần trăm"] = "10"
            }, 3);
            var clauseList = new List<FinanceClauseItemData> { yoroClause, sellOnIn, sellOnOut };
            FinanceEditorTableHelper.InferClauseDirectionsFromRoster(clauseList, new[] { "Leny Yoro", "Luke Shaw", "Bruno Fernandes" });
            Equal("outgoing", yoroClause.Direction, "Active squad player Leny Yoro inferred outgoing");
            Equal("incoming", sellOnIn.Direction, "Sold player Tynan Thompson stays incoming");
            Equal("outgoing", sellOnOut.Direction, "Active squad player Luke Shaw sell-on inferred outgoing");

            // 3. Nợ và các khoản vay: Khoản nợ ban đầu + Trả góp hàng tháng + Trả lãi hàng tháng -> effective APR & clean type
            var debtRow = new Dictionary<string, string>
            {
                ["Khoản nợ ban đầu"] = "415000000",
                ["Nguồn"] = "Ngân hàng",
                ["Trả góp hàng tháng"] = "8017000",
                ["Trả lãi hàng tháng"] = "983102",
                ["Trả góp có điều kiện"] = "0",
                ["Ngày bắt đầu"] = "2026-06-10",
                ["Ngày kết thúc"] = "2031-06-10",
                ["Bao gồm trong tính toán FPP"] = "true",
                ["Thanh toán chỉ tính lãi."] = "false"
            };
            var debt = FinanceEditorTableHelper.ParseDebtRow(debtRow, "Ngân hàng: £415,000,000");
            Check(debt != null, "VN Bank Loan parsed");
            Equal("Bank Loan", debt.Type, "Raw currency rowName normalized to clean Bank Loan type");
            Equal("Ngân hàng", debt.Source, "Debt source Ngân hàng");
            Equal(415_000_000L, debt.RemainingAmount, "RemainingAmount read from Khoản nợ ban đầu (£415M)");
            Equal(8_017_000L, debt.MonthlyPayment, "MonthlyPayment read from Trả góp hàng tháng (£8.017M)");
            Check(debt.InterestRate > 2.5 && debt.InterestRate < 3.2, $"Effective APR computed from monthly interest (~2.84%, got {debt.InterestRate})");
            Equal("2031-06-10", debt.EndDate, "Debt endDate 2031-06-10");
            Check(debt.Notes.Contains("FFP"), "Debt notes include FFP flag");

            // 4. Fixtures: ResolveFixtureTeams never returns own club as opponent when HomeTeam/AwayTeam both bound
            var fxHome = BridgeController.ResolveFixtureTeams(
                "Man Utd", "Man Utd", 680,
                "Man Utd", 680, "c_680", 8150,
                "Rosenborg", 1234, "c_1234", 5800,
                false);
            Equal(true, fxHome.isHome, "Man Utd as HomeTeam resolves isHome=true even when fallbackIsHome=false");
            Equal("Rosenborg", fxHome.oppName, "True away opponent Rosenborg selected (never Man Utd)");
            Equal(1234L, fxHome.oppUid, "Opponent UID 1234 preserved");

            var fxAway = BridgeController.ResolveFixtureTeams(
                "Man Utd", "Man Utd", 680,
                "Arsenal", 602, "c_602", 8800,
                "Man Utd", 680, "c_680", 8150,
                true);
            Equal(false, fxAway.isHome, "Man Utd as AwayTeam resolves isHome=false");
            Equal("Arsenal", fxAway.oppName, "True home opponent Arsenal selected");
            Equal("Rosenborg", BridgeController.ResolveOpponentFromFixtureName("Man Utd v Rosenborg", "Man Utd", "Man Utd"), "ResolveOpponentFromFixtureName strips own club");
        }

        private static void TestWriteRefreshAndFieldMetaOptionHelpers()
        {
            // Targeted section path matching for post-write handle refresh
            Equal(true, WriteRefreshPathHelper.IsPathAncestorOrMatch("Chỉ số", "Chỉ số > Chỉ số chính > Huấn luyện"), "Root ancestor matches target path");
            Equal(true, WriteRefreshPathHelper.IsPathAncestorOrMatch("Chỉ số > Chỉ số chính", "Chỉ số > Chỉ số chính > Huấn luyện"), "Mid ancestor matches target path");
            Equal(true, WriteRefreshPathHelper.IsPathAncestorOrMatch("Chỉ số > Chỉ số chính > Huấn luyện", "Chỉ số > Chỉ số chính > Huấn luyện"), "Exact path matches");
            Equal(false, WriteRefreshPathHelper.IsPathAncestorOrMatch("Hợp đồng", "Chỉ số > Chỉ số chính > Huấn luyện"), "Unrelated branch skipped");
            Equal(false, WriteRefreshPathHelper.IsPathAncestorOrMatch("Chỉ số > Chỉ số chính > Huấn luyện", "Chỉ số > Chỉ số chính > Huấn luyện tinh thần"), "Prefix without ' > ' separator does NOT false-match");

            // Enum option fast-sync vs lazy-async guard (never emit blank {value:"", label:""})
            Equal(false, WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath("", ""), "Empty value+label skips sync fast path");
            Equal(false, WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath("2", ""), "Missing label skips sync fast path so BindObjProps resolves DisplayValue");
            Equal(false, WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath("", "Tóc nâu"), "Missing value skips sync fast path");
            Equal(true, WriteRefreshPathHelper.ShouldTakeSyncOptionFastPath("2", "Tóc nâu"), "Populated value+label takes sync fast path");
            Equal(false, WriteRefreshPathHelper.IsUsableOption("", ""), "Blank option rejected");
            Equal(false, WriteRefreshPathHelper.IsUsableOption("  ", "  "), "Whitespace-only option rejected");
            Equal(true, WriteRefreshPathHelper.IsUsableOption("0", "Tóc đen"), "Valid option accepted");

            // [v6.0.6] Silent-drop readback detection for automatic self-healing retry
            Equal(true, WriteRefreshPathHelper.LooksSilentlyDropped("number", "13", "20", "13"), "Unchanged numeric readback detected as silent drop");
            Equal(false, WriteRefreshPathHelper.LooksSilentlyDropped("number", "13", "20", "20"), "Accepted numeric write is NOT a silent drop");
            Equal(false, WriteRefreshPathHelper.LooksSilentlyDropped("number", "13", "25", "20"), "Clamped numeric write (13->25->20) is NOT a silent drop");
            Equal(false, WriteRefreshPathHelper.LooksSilentlyDropped("number", "20", "20", "20"), "No-op identical write is NOT a silent drop");
            Equal(true, WriteRefreshPathHelper.LooksSilentlyDropped("cash", "1000000", "50000000", "1000000"), "Unchanged cash readback detected as silent drop");
            Equal(true, WriteRefreshPathHelper.LooksSilentlyDropped("boolean", "false", "true", "false"), "Unchanged bool readback detected as silent drop");
            Equal(false, WriteRefreshPathHelper.LooksSilentlyDropped("boolean", "false", "true", "true"), "Accepted bool write is NOT a silent drop");
            Equal(false, WriteRefreshPathHelper.LooksSilentlyDropped("string", "Old", "New", "Old"), "String kind skipped from numeric/bool silent-drop check");
        }

        private static void TestSilentDropRejectionLockedZeroAndCanonicalActions()
        {
            // [v6.0.7] Bug A: Silent-drop retry -> write_rejected escalation
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.RetryAutoHeal,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, false, true, "number", "0", "20", "0"),
                "Attempt 0 silent drop with active session triggers RetryAutoHeal");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(1, false, true, "number", "0", "20", "0"),
                "Attempt 1 persistent silent drop (0->20, readback=0) triggers Rejected (write_rejected)");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, false, false, "number", "0", "20", "0"),
                "Silent drop without healable session triggers Rejected immediately");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Accepted,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(1, false, true, "number", "0", "20", "20"),
                "Attempt 1 accepted write (0->20, readback=20) returns Accepted");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Accepted,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(1, false, true, "number", "10", "25", "20"),
                "Clamped write (10->25, readback=20) returns Accepted");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Accepted,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(1, false, true, "number", "20", "20", "20"),
                "No-op write (20->20, readback=20) returns Accepted");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(1, true, true, "number", "0", "20", "0"),
                "Table cell silent drop on attempt 1 is honestly Rejected");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, true, true, "number", "0", "20", "0"),
                "Table cell silent drop on attempt 0 is immediately Rejected (cannot auto-heal in-place)");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, true, true, "cash", "50000", "100000", "50000"),
                "Table cell cash silent drop is honestly Rejected");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, true, true, "boolean", "false", "true", "false"),
                "Table cell boolean silent drop is honestly Rejected");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Accepted,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, true, true, "number", "5", "10", "10"),
                "Table cell accepted numeric write returns Accepted");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Accepted,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, true, true, "number", "5", "25", "10"),
                "Table cell clamped numeric write returns Accepted");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Accepted,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(0, true, true, "number", "10", "10", "10"),
                "Table cell no-op numeric write returns Accepted");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(1, false, true, "cash", "1000000", "50000000", "1000000"),
                "Persistent cash silent drop on retry triggers Rejected");
            Equal(
                WriteRefreshPathHelper.SilentDropResolution.Rejected,
                WriteRefreshPathHelper.ResolveSilentDropOutcome(1, false, true, "boolean", "false", "true", "false"),
                "Persistent boolean silent drop on retry triggers Rejected");

            Equal(
                "FM27 từ chối thay đổi 'Đàm phán' (giá trị vẫn là 0 — trường này bị game khóa hoặc chỉ đọc)",
                WriteRefreshPathHelper.FormatWriteRejectedMessage("Đàm phán", "0"),
                "FormatWriteRejectedMessage produces exact Vietnamese rejection diagnostic");

            // [v6.0.7] Bug A: Locked-zero Human Manager staff attribute detection (value=0 while MinValue>=1 or min==max==0)
            Equal(true, WriteRefreshPathHelper.IsZeroNumericString("0"), "IsZeroNumericString('0')");
            Equal(true, WriteRefreshPathHelper.IsZeroNumericString(" 0.0 "), "IsZeroNumericString(' 0.0 ')");
            Equal(false, WriteRefreshPathHelper.IsZeroNumericString("1"), "IsZeroNumericString('1') is false");
            Equal(false, WriteRefreshPathHelper.IsZeroNumericString(""), "IsZeroNumericString('') is false");

            Equal(true, WriteRefreshPathHelper.IsLockedZeroField("0", "1", "20"), "value=0 with min=1, max=20 (Human Manager Đàm phán/Physio/SportsScience/TacticalKnowledge) is locked-zero");
            Equal(true, WriteRefreshPathHelper.IsLockedZeroField("0", "0", "0"), "value=0 with min=0, max=0 is locked-zero");
            Equal(false, WriteRefreshPathHelper.IsLockedZeroField("0", "0", "20"), "value=0 with min=0, max=20 (valid 0..20 role/reputation) is NOT locked-zero");
            Equal(false, WriteRefreshPathHelper.IsLockedZeroField("1", "1", "20"), "value=1 with min=1, max=20 is NOT locked-zero");
            Equal(false, WriteRefreshPathHelper.IsLockedZeroField("20", "1", "20"), "value=20 with min=1, max=20 is NOT locked-zero");
            Equal(false, WriteRefreshPathHelper.IsLockedZeroField("0", "", "20"), "Missing minValue does NOT falsely lock field");

            // [v6.0.7] Bug B: CanonicalActionHelper defaults ALL valid FM27 ActionIDs to canonical execution
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.PlayerRemoveAllInjuries), "PlayerRemoveAllInjuries defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.PlayerRemoveAllBans), "PlayerRemoveAllBans defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.PlayerRemoveAllUnhappiness), "PlayerRemoveAllUnhappiness defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.PlayerMaximiseTacticalUnderstanding), "PlayerMaximiseTacticalUnderstanding defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.TeamRemoveAllInjuries), "TeamRemoveAllInjuries defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.TeamRemoveAllBans), "TeamRemoveAllBans defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.TeamRemoveAllUnhappiness), "TeamRemoveAllUnhappiness defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.TeamChangeAllMorale), "TeamChangeAllMorale defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.TeamContainerAllowSquadRegistrationAnytime), "TeamContainerAllowSquadRegistrationAnytime defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.PersonFreezeAttributes), "PersonFreezeAttributes defaults to canonical");
            Equal(true, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.PersonAskNotToRetire), "PersonAskNotToRetire defaults to canonical");
            Equal(false, CanonicalActionHelper.IsDefaultCanonicalAction(ActionID.None), "ActionID.None is NOT canonical");

            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PlayerRemoveAllInjuries, null), "ShouldUseCanonicalExecution(PlayerRemoveAllInjuries, null) == true");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PlayerRemoveAllBans, null), "ShouldUseCanonicalExecution(PlayerRemoveAllBans, null) == true");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PlayerRemoveAllUnhappiness, null), "ShouldUseCanonicalExecution(PlayerRemoveAllUnhappiness, null) == true");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.TeamRemoveAllInjuries, null), "ShouldUseCanonicalExecution(TeamRemoveAllInjuries, null) == true");
            Equal(false, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PlayerRemoveAllInjuries, false), "Explicit canonical=false override is respected");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PlayerRemoveAllInjuries, true), "Explicit canonical=true override is respected");
            Equal(false, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.None, true), "ActionID.None always returns false even with explicit canonical=true");
        }

        private sealed class SyntheticRamAccessor : ILiveRamAccessor
        {
            private readonly Dictionary<long, byte[]> _regions = new Dictionary<long, byte[]>();
            private readonly HashSet<long> _readOnlyRegions = new HashSet<long>();
            public int WriteOps { get; private set; }

            public IntPtr Allocate(long baseAddr, int size, bool readOnly = false)
            {
                _regions[baseAddr] = new byte[size];
                if (readOnly) _readOnlyRegions.Add(baseAddr);
                return new IntPtr(baseAddr);
            }

            public void SetReadOnly(long baseAddr, bool readOnly)
            {
                if (readOnly) _readOnlyRegions.Add(baseAddr);
                else _readOnlyRegions.Remove(baseAddr);
            }

            public void ResetWriteCount() => WriteOps = 0;

            private bool TryLocate(IntPtr address, int size, out long regionBase, out byte[] buf, out int offset)
            {
                long a = address.ToInt64();
                foreach (var kv in _regions)
                {
                    if (a >= kv.Key && a + size <= kv.Key + kv.Value.Length)
                    {
                        regionBase = kv.Key;
                        buf = kv.Value;
                        offset = (int)(a - kv.Key);
                        return true;
                    }
                }
                regionBase = 0;
                buf = null;
                offset = 0;
                return false;
            }

            public bool IsReadable(IntPtr address, int size) => TryLocate(address, size, out _, out _, out _);

            public bool IsWritable(IntPtr address, int size)
            {
                return TryLocate(address, size, out long b, out _, out _) && !_readOnlyRegions.Contains(b);
            }

            public byte ReadByte(IntPtr address)
            {
                if (!TryLocate(address, 1, out _, out var buf, out int off)) throw new InvalidOperationException();
                return buf[off];
            }

            public short ReadInt16(IntPtr address)
            {
                if (!TryLocate(address, 2, out _, out var buf, out int off)) throw new InvalidOperationException();
                return BitConverter.ToInt16(buf, off);
            }

            public int ReadInt32(IntPtr address)
            {
                if (!TryLocate(address, 4, out _, out var buf, out int off)) throw new InvalidOperationException();
                return BitConverter.ToInt32(buf, off);
            }

            public uint ReadUInt32(IntPtr address) => unchecked((uint)ReadInt32(address));

            public long ReadInt64(IntPtr address)
            {
                if (!TryLocate(address, 8, out _, out var buf, out int off)) throw new InvalidOperationException();
                return BitConverter.ToInt64(buf, off);
            }

            public IntPtr ReadPtr(IntPtr address) => new IntPtr(ReadInt64(address));

            public void WriteByte(IntPtr address, byte value)
            {
                if (!TryLocate(address, 1, out _, out var buf, out int off)) throw new InvalidOperationException();
                buf[off] = value;
                WriteOps++;
            }

            public void WriteInt16(IntPtr address, short value)
            {
                if (!TryLocate(address, 2, out _, out var buf, out int off)) throw new InvalidOperationException();
                var b = BitConverter.GetBytes(value);
                buf[off] = b[0];
                buf[off + 1] = b[1];
                WriteOps++;
            }

            public void WriteInt32(IntPtr address, int value)
            {
                if (!TryLocate(address, 4, out _, out var buf, out int off)) throw new InvalidOperationException();
                Buffer.BlockCopy(BitConverter.GetBytes(value), 0, buf, off, 4);
                WriteOps++;
            }

            public void PutInt32(IntPtr address, int value)
            {
                if (!TryLocate(address, 4, out _, out var buf, out int off)) throw new InvalidOperationException();
                Buffer.BlockCopy(BitConverter.GetBytes(value), 0, buf, off, 4);
            }

            public void PutInt64(IntPtr address, long value)
            {
                if (!TryLocate(address, 8, out _, out var buf, out int off)) throw new InvalidOperationException();
                Buffer.BlockCopy(BitConverter.GetBytes(value), 0, buf, off, 8);
            }

            public void PutByteRaw(IntPtr address, byte value)
            {
                if (!TryLocate(address, 1, out _, out var buf, out int off)) throw new InvalidOperationException();
                buf[off] = value;
            }

            public void PutInt16Raw(IntPtr address, short value)
            {
                if (!TryLocate(address, 2, out _, out var buf, out int off)) throw new InvalidOperationException();
                Buffer.BlockCopy(BitConverter.GetBytes(value), 0, buf, off, 2);
            }
        }

        private static void TestHybridRamCodecAndRegistry()
        {
            // Exhaustive scaled byte round-trip for 1..20 matching FM27's exact (raw + 2) / 5 formula
            for (int v = 1; v <= 20; v++)
            {
                byte enc = RamFieldCodec.EncodeScaledByte(v);
                Equal((byte)(v * 5), enc, $"EncodeScaledByte({v})");
                Equal(v, RamFieldCodec.DecodeScaledByte(enc), $"DecodeScaledByte({enc}) == {v}");
            }
            Equal(1, RamFieldCodec.DecodeScaledByte(0), "DecodeScaledByte(0) clamps to 1");
            Equal(1, RamFieldCodec.DecodeScaledByte(7), "DecodeScaledByte(7) == 1");
            Equal(2, RamFieldCodec.DecodeScaledByte(8), "DecodeScaledByte(8) == 2");
            Equal(20, RamFieldCodec.DecodeScaledByte(100), "DecodeScaledByte(100) == 20");
            Equal((byte)100, RamFieldCodec.EncodeScaledByte(99), "EncodeScaledByte(99) clamps to 100");
            Equal((byte)5, RamFieldCodec.EncodeScaledByte(-5), "EncodeScaledByte(-5) clamps to 5");

            // Strict Vietnamese & English collision-free disambiguation tests
            var stamina = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất", "Thể lực", PersonRamClass.ActualPlayer);
            Check(stamina != null && stamina.CanonicalKey == "stamina" && stamina.Offset == 0x150 + 52, "Player Physical 'Thể lực' -> PLAYING_DATA[52]");

            var fitNoMatch = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Thể lực", "Thể lực", PersonRamClass.ActualPlayer);
            Check(fitNoMatch == null, "'Thể lực' inside Fitness section must NOT map to Stamina");

            var cond = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Thể lực", "Thể trạng chung", PersonRamClass.ActualPlayer);
            Check(cond != null && cond.CanonicalKey == "condition" && cond.Offset == 0x25C && cond.Encoding == RamFieldEncoding.Int16Direct, "Player 'Thể trạng chung' -> ap+0x25C");

            var sharp = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Thể lực", "Độ bén trận đấu", PersonRamClass.ActualPlayer);
            Check(sharp != null && sharp.CanonicalKey == "sharpness" && sharp.Offset == 0x258, "Player 'Độ bén trận đấu' -> ap+0x258");

            var fatigue = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Thể lực", "Mệt mỏi", PersonRamClass.ActualPlayer);
            Check(fatigue != null && fatigue.CanonicalKey == "fatigue" && fatigue.Offset == 0x25A && fatigue.MinValue == -500, "Player 'Mệt mỏi' -> ap+0x25A (-500..1000)");

            var gkPos = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Vị trí", "Goalkeeper", PersonRamClass.ActualPlayer);
            Check(gkPos != null && gkPos.CanonicalKey == "pos_gk" && gkPos.Offset == 0x150 + 0 && gkPos.Encoding == RamFieldEncoding.ByteDirect, "Player Position 'Goalkeeper' -> PLAYING_DATA[0] direct");

            var staffGk = RamFieldRegistry.Resolve("StaffDetailsSections", "Chỉ số > Chỉ số chính > Chỉ số chính > Huấn luyện", "Thủ môn", PersonRamClass.HumanNonPlayer);
            Check(staffGk != null && staffGk.CanonicalKey == "staff_goalkeepers" && staffGk.Offset == 0x2B && staffGk.Encoding == RamFieldEncoding.ByteScaledNonPlayer, "Staff Coaching 'Thủ môn' -> np+0x2B scaled");

            var staffFit = RamFieldRegistry.Resolve("StaffDetailsSections", "Chỉ số > Chỉ số chính > Chỉ số chính > Huấn luyện", "Thể lực", PersonRamClass.ActualNonPlayer);
            Check(staffFit != null && staffFit.CanonicalKey == "staff_fitness" && staffFit.Offset == 0x34, "Staff Coaching 'Thể lực' -> np+0x34");

            var staffAtk = RamFieldRegistry.Resolve("StaffDetailsSections", "Chỉ số > Chỉ số chính > Chỉ số chính > Huấn luyện", "Tấn công", PersonRamClass.HumanNonPlayer);
            Check(staffAtk != null && staffAtk.CanonicalKey == "staff_attacking" && staffAtk.Offset == 0x32 && staffAtk.Encoding == RamFieldEncoding.ByteScaledNonPlayer, "Staff Coaching 'Tấn công' -> np+0x32 scaled");

            var tendAtk = RamFieldRegistry.Resolve("StaffDetailsSections", "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Xu hướng", "Tấn công", PersonRamClass.HumanNonPlayer);
            Check(tendAtk != null && tendAtk.CanonicalKey == "tend_attacking" && tendAtk.Offset == 0x10 && tendAtk.Encoding == RamFieldEncoding.ByteDirect, "Staff Tendency 'Tấn công' -> np+0x10 direct");

            var playerDet = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Chỉ số chính > Chỉ số chính > Tinh thần", "Quyết tâm", PersonRamClass.ActualPlayer);
            Check(playerDet != null && playerDet.CanonicalKey == "determination" && playerDet.Offset == 0x150 + 66, "Player 'Quyết tâm' -> PLAYING_DATA[66]");

            var staffDet = RamFieldRegistry.Resolve("StaffDetailsSections", "Chỉ số > Chỉ số chính > Chỉ số chính > Huấn luyện tinh thần", "Quyết tâm", PersonRamClass.HumanNonPlayer);
            Check(staffDet != null && staffDet.CanonicalKey == "staff_determination" && staffDet.Offset == 0x1D && staffDet.Encoding == RamFieldEncoding.ByteScaledNonPlayer, "Staff 'Quyết tâm' -> np+0x1D scaled");

            var playerAdap = RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Chung", "Khả năng thích nghi", PersonRamClass.ActualPlayer);
            var mgrAdap = RamFieldRegistry.Resolve("StaffDetailsSections", "Chỉ số > Chỉ số chính > Chỉ số chính > Huấn luyện tinh thần", "Khả năng thích nghi", PersonRamClass.HumanNonPlayer);
            Check(playerAdap != null && playerAdap.TargetBase == RamFieldTargetBase.PersonBase && playerAdap.Offset == 0x70, "Player Adaptability -> personPtr+0x70");
            Check(mgrAdap != null && mgrAdap.TargetBase == RamFieldTargetBase.PersonBase && mgrAdap.Offset == 0x70, "Manager Adaptability -> personPtr+0x70");

            // Exclusions: recommended CA, contracts, staff roles, player traits, national team
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Chỉ số chính > Năng lực", "Khả năng hiện tại được đề xuất", PersonRamClass.ActualPlayer) == null, "Recommended CA excluded");
            Check(RamFieldRegistry.Resolve("ClubContractSections", "Hợp đồng câu lạc bộ > Chi tiết", "Lương", PersonRamClass.ActualPlayer) == null, "Contract Wage excluded");
            Check(RamFieldRegistry.Resolve("StaffDetailsSections", "Chỉ số > Vai trò nhân viên", "HLV trưởng", PersonRamClass.HumanNonPlayer) == null, "Staff Roles excluded");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "Chỉ số > Đặc điểm cầu thủ", "Thích chuyền dài", PersonRamClass.ActualPlayer) == null, "Player Traits excluded");

            // Vault / Freeze regression: sectionGroup="Sections" with real attribute path must still resolve to RAM spec
            var vaultFin = RamFieldRegistry.Resolve("Sections", "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật", "Dứt điểm", PersonRamClass.ActualPlayer);
            Check(vaultFin != null && vaultFin.CanonicalKey == "finishing" && vaultFin.Offset == 0x150 + 17, "Vault sectionGroup='Sections' + Technical path resolves Dứt điểm -> finishing");
            var detailsHeight = RamFieldRegistry.Resolve("Sections", "Chi tiết", "Chiều cao", PersonRamClass.ActualPlayer);
            Check(detailsHeight != null && detailsHeight.CanonicalKey == "height" && detailsHeight.Offset == 0x22E, "sectionGroup='Sections' + Chi tiết resolves Chiều cao -> height");
            Check(RamFieldRegistry.Resolve("Sections", "Chi tiết", "Dứt điểm", PersonRamClass.ActualPlayer) == null, "sectionGroup='Sections' + Chi tiết excludes non-height fields");
        }

        private static void TestHybridRamEngineSyntheticEndToEndAndSafetyGates()
        {
            var mem = new SyntheticRamAccessor();
            const long ModBase = 0x180000000L;
            const uint DbRva = 0x10000U;
            const int PersonTblOff = 0x68;
            const int VecOff = 0x80;
            const uint PersonTblVtRva = 0x2000U;
            const uint PlayingDataVtRva = 0x3000U;
            const uint ActualPlayerTdRva = 0x4000U;
            const uint ActualNonPlayerTdRva = 0x4100U;
            const uint HumanNonPlayerTdRva = 0x4200U;
            const uint PlayerAndNonPlayerTdRva = 0x4300U;

            // Allocate module static DATABASE region + RTTI vtables/COLs
            mem.Allocate(ModBase, 0x20000);
            var personTablePtr = mem.Allocate(0x20000000L, 0x100);
            var vecPtr = mem.Allocate(0x20010000L, 0x20);
            var arrPtr = mem.Allocate(0x20020000L, 16 * 8); // 16 slots

            mem.PutInt64(new IntPtr(ModBase + DbRva + PersonTblOff), personTablePtr.ToInt64());
            mem.PutInt64(personTablePtr, ModBase + PersonTblVtRva);
            mem.PutInt64(new IntPtr(personTablePtr.ToInt64() + VecOff), vecPtr.ToInt64());
            mem.PutInt64(vecPtr, arrPtr.ToInt64());
            mem.PutInt64(new IntPtr(vecPtr.ToInt64() + 8), arrPtr.ToInt64() + 16 * 8);

            // Build ACTUAL_PLAYER (dbIdx=5, uid=43124203, subObjOffset=0x288)
            var apFull = mem.Allocate(0x30000000L, 0x320);
            var apPerson = new IntPtr(apFull.ToInt64() + 0x288);
            var apCol = mem.Allocate(0x21000000L, 32);
            var apVtMeta = mem.Allocate(0x21001000L, 32);
            mem.PutInt32(apCol, 1); // sig
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 4), 0x288); // subObjOffset
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 12), (int)ActualPlayerTdRva);
            mem.PutInt64(apVtMeta, apCol.ToInt64());
            mem.PutInt64(apPerson, apVtMeta.ToInt64() + 8); // vtable ptr (vtable[-1] == col)
            mem.PutInt32(new IntPtr(apPerson.ToInt64() + 0x08), 5);
            mem.PutInt32(new IntPtr(apPerson.ToInt64() + 0x0C), 43124203);
            mem.PutInt64(new IntPtr(apFull.ToInt64() + 0x148), ModBase + PlayingDataVtRva);
            mem.PutByteRaw(new IntPtr(apFull.ToInt64() + 0x278), 0x80); // ScaleFlag < 0 (1..100 scaled!)
            // Populate realistic Bruno Fernandes values
            mem.PutByteRaw(new IntPtr(apFull.ToInt64() + 0x150 + 10), 20); // AMC = 20 (direct)
            mem.PutByteRaw(new IntPtr(apFull.ToInt64() + 0x150 + 22), 90); // Passing = 18 * 5 = 90
            mem.PutByteRaw(new IntPtr(apFull.ToInt64() + 0x150 + 17), 75); // Finishing = 15 * 5 = 75
            mem.PutByteRaw(new IntPtr(apFull.ToInt64() + 0x150 + 52), 100); // Stamina = 20 * 5 = 100
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x22E), 179); // Height
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x258), 6550); // Sharpness
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x25A), -183); // Fatigue
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x25C), 9500); // Condition
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x264), 178); // CA
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x266), 178); // PA
            mem.PutByteRaw(new IntPtr(apPerson.ToInt64() + 0x74), 19); // Professionalism = 19 (direct)
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 5 * 8), apPerson.ToInt64());

            // Build HUMAN_NON_PLAYER (dbIdx=9, uid=2002087937, subObjOffset=0x440)
            var mgrFull = mem.Allocate(0x31000000L, 0x500);
            var mgrPerson = new IntPtr(mgrFull.ToInt64() + 0x440);
            var mgrCol = mem.Allocate(0x21002000L, 32);
            var mgrVtMeta = mem.Allocate(0x21003000L, 32);
            mem.PutInt32(mgrCol, 1);
            mem.PutInt32(new IntPtr(mgrCol.ToInt64() + 4), 0x440);
            mem.PutInt32(new IntPtr(mgrCol.ToInt64() + 12), (int)HumanNonPlayerTdRva);
            mem.PutInt64(mgrVtMeta, mgrCol.ToInt64());
            mem.PutInt64(mgrPerson, mgrVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(mgrPerson.ToInt64() + 0x08), 9);
            mem.PutInt32(new IntPtr(mgrPerson.ToInt64() + 0x0C), 2002087937);
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0xEB), 1); // NonPlayer scaled bit 0 = 1
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x32), 80); // Attacking = 16*5
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x1D), 85); // Determination = 17*5
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x41), 0); // Locked-zero Negotiating
            mem.PutInt16Raw(new IntPtr(mgrFull.ToInt64() + 0xDA), 180); // Staff CA
            mem.PutInt16Raw(new IntPtr(mgrFull.ToInt64() + 0xDC), 200); // Staff PA
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 9 * 8), mgrPerson.ToInt64());

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(ModBase), new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)ModBase,
                DatabaseInstanceRva = DbRva,
                PersonTableOffset = PersonTblOff,
                PersonTableVecOffset = VecOff,
                PersonDbTableVtableRva = PersonTblVtRva,
                PlayingDataVtableRva = PlayingDataVtRva,
                ActualPlayerTypeDescRva = ActualPlayerTdRva,
                ActualNonPlayerTypeDescRva = ActualNonPlayerTdRva,
                HumanNonPlayerTypeDescRva = HumanNonPlayerTdRva,
                PlayerAndNonPlayerTypeDescRva = PlayerAndNonPlayerTdRva
            });

            // Build player session
            var pSession = new EntitySession(1, "person:43124203", null) { Category = EntityCategory.Person, Uid = 43124203, DbIndex = 5 };
            var fPassing = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật", Name = "Chuyền bóng", Kind = "number", Value = "18" };
            var fFinishing = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật", Name = "Dứt điểm", Kind = "number", Value = "15" };
            var fAmc = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Vị trí", Name = "Tiền vệ tấn công trung tâm", Kind = "number", Value = "20" };
            var fCond = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Thể lực", Name = "Thể trạng chung", Kind = "number", Value = "9500" };
            var fFatigue = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Thể lực", Name = "Mệt mỏi", Kind = "number", Value = "-183" };
            var fCa = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Chỉ số chính > Năng lực", Name = "Năng lực hiện tại", Kind = "number", Value = "178" };
            var fPa = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Chỉ số chính > Năng lực", Name = "Tiềm năng", Kind = "number", Value = "178" };
            var fPro = new FieldRecord { OwnerSession = pSession, SectionGroup = "PlayerAttributeSections", PathLabel = "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Chung", Name = "Sự chuyên nghiệp", Kind = "number", Value = "19" };
            pSession.SnapshotFields = new[] { fPassing, fFinishing, fAmc, fCond, fFatigue, fCa, fPa, fPro };

            // Happy path writes!
            mem.ResetWriteCount();
            Check(engine.TryWriteField(fPassing, "20", out var r1) && r1.Written && r1.WrittenValue == "20", "RAM write Passing 18->20 succeeds");
            Equal((byte)100, mem.ReadByte(new IntPtr(apFull.ToInt64() + 0x150 + 22)), "Passing raw RAM byte == 100 (scaled)");
            Equal("20", fPassing.Value, "FieldRecord.Value updated immediately to 20");

            Check(engine.TryWriteField(fFinishing, "19", out var r2) && r2.Written && r2.WrittenValue == "19", "RAM write Finishing 15->19 succeeds (after prior RAM write)");
            Equal((byte)95, mem.ReadByte(new IntPtr(apFull.ToInt64() + 0x150 + 17)), "Finishing raw RAM byte == 95");

            Check(engine.TryWriteField(fCond, "10000", out var r3) && r3.Written && r3.WrittenValue == "10000", "RAM write Condition 9500->10000 succeeds");
            Equal((short)10000, mem.ReadInt16(new IntPtr(apFull.ToInt64() + 0x25C)), "Condition raw int16 == 10000");

            Check(engine.TryWriteField(fFatigue, "-400", out var r4) && r4.Written && r4.WrittenValue == "-400", "RAM write negative Fatigue -183->-400 succeeds");
            Equal((short)-400, mem.ReadInt16(new IntPtr(apFull.ToInt64() + 0x25A)), "Fatigue raw int16 == -400");

            Check(engine.TryWriteField(fPro, "20", out var r5) && r5.Written && r5.WrittenValue == "20", "RAM write Personality Professionalism 19->20 succeeds");
            Equal((byte)20, mem.ReadByte(new IntPtr(apPerson.ToInt64() + 0x74)), "Professionalism raw byte at personPtr+0x74 == 20 (direct)");

            // Human Manager happy path & locked-zero ReadOnly gate!
            var mSession = new EntitySession(2, "person:2002087937", null) { Category = EntityCategory.Person, Uid = 2002087937, DbIndex = 9 };
            var fMgrAtk = new FieldRecord { OwnerSession = mSession, SectionGroup = "StaffDetailsSections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Huấn luyện", Name = "Tấn công", Kind = "number", Value = "16" };
            var fMgrDet = new FieldRecord { OwnerSession = mSession, SectionGroup = "StaffDetailsSections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Huấn luyện tinh thần", Name = "Quyết tâm", Kind = "number", Value = "17" };
            var fMgrNeg = new FieldRecord { OwnerSession = mSession, SectionGroup = "StaffDetailsSections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Kiến thức", Name = "Đàm phán", Kind = "number", Value = "0", IsReadOnly = true };
            var fMgrCa = new FieldRecord { OwnerSession = mSession, SectionGroup = "StaffDetailsSections", PathLabel = "Chỉ số > Chỉ số chính > Năng lực", Name = "Năng lực hiện tại", Kind = "number", Value = "180" };
            var fMgrPa = new FieldRecord { OwnerSession = mSession, SectionGroup = "StaffDetailsSections", PathLabel = "Chỉ số > Chỉ số chính > Năng lực", Name = "Tiềm năng", Kind = "number", Value = "200" };
            mSession.SnapshotFields = new[] { fMgrAtk, fMgrDet, fMgrNeg, fMgrCa, fMgrPa };

            Check(engine.TryWriteField(fMgrAtk, "20", out var rm1) && rm1.Written && rm1.WrittenValue == "20", "Human Manager Attacking 16->20 via subObjOffset=0x440 succeeds");
            Equal((byte)100, mem.ReadByte(new IntPtr(mgrFull.ToInt64() + 0x32)), "Human Manager Attacking raw byte == 100");
            Check(engine.TryWriteField(fMgrDet, "20", out var rm2) && rm2.Written && rm2.WrittenValue == "20", "Human Manager Determination 17->20 succeeds");
            Equal((byte)100, mem.ReadByte(new IntPtr(mgrFull.ToInt64() + 0x1D)), "Human Manager Determination raw byte == 100");

            // ---- SAFETY GATE REFUSAL TESTS (MUST WRITE 0 BYTES!) ----
            mem.ResetWriteCount();

            // Gate 0: ReadOnly locked-zero field refused
            Check(!engine.TryWriteField(fMgrNeg, "20", out var g0) && !g0.Written, "Safety Gate 0 refuses IsReadOnly Human Manager field");
            Equal(0, mem.WriteOps, "Gate 0 wrote 0 bytes");

            // Gate 3: Target pre-value mismatch refused (fFinishing is 19 in RAM, pretend IGE thinks 12)
            fFinishing.Value = "12";
            Check(!engine.TryWriteField(fFinishing, "20", out var g3) && !g3.Written && g3.FallbackReason.StartsWith("pre_value_mismatch", StringComparison.Ordinal), "Safety Gate 3 refuses pre-value mismatch");
            Equal(0, mem.WriteOps, "Gate 3 wrote 0 bytes");
            fFinishing.Value = "19";

            // Gate 2: Multi-field fingerprint mismatch refused (corrupt CA in RAM from 178 -> 150)
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x264), 150);
            Check(!engine.TryWriteField(fFinishing, "20", out var g2) && !g2.Written && g2.FallbackReason.StartsWith("fingerprint_mismatch", StringComparison.Ordinal), "Safety Gate 2 refuses fingerprint mismatch");
            Equal(0, mem.WriteOps, "Gate 2 wrote 0 bytes");
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x264), 178);

            // Gate 1C: PLAYING_DATA vtable mismatch refused
            mem.PutInt64(new IntPtr(apFull.ToInt64() + 0x148), ModBase + 0x9999U);
            Check(!engine.TryWriteField(fFinishing, "20", out var g1c) && !g1c.Written && g1c.FallbackReason.StartsWith("playing_data_vtable_mismatch", StringComparison.Ordinal), "Safety Gate 1C refuses PLAYING_DATA vtable mismatch");
            Equal(0, mem.WriteOps, "Gate 1C wrote 0 bytes");
            mem.PutInt64(new IntPtr(apFull.ToInt64() + 0x148), ModBase + PlayingDataVtRva);

            // Gate 1A: UID mismatch refused
            mem.PutInt32(new IntPtr(apPerson.ToInt64() + 0x0C), 99999999);
            Check(!engine.TryWriteField(fFinishing, "20", out var g1a) && !g1a.Written && g1a.FallbackReason.StartsWith("identity_mismatch", StringComparison.Ordinal), "Safety Gate 1A refuses UID mismatch");
            Equal(0, mem.WriteOps, "Gate 1A wrote 0 bytes");
            mem.PutInt32(new IntPtr(apPerson.ToInt64() + 0x0C), 43124203);

            // Gate 4: Read-only page refused
            mem.SetReadOnly(0x30000000L, true);
            Check(!engine.TryWriteField(fFinishing, "20", out var g4) && !g4.Written && g4.FallbackReason == "target_page_not_writable", "Safety Gate 4 refuses non-writable page");
            Equal(0, mem.WriteOps, "Gate 4 wrote 0 bytes");
            mem.SetReadOnly(0x30000000L, false);

            // Non-person entity refused
            var clubSession = new EntitySession(3, "club:680", null) { Category = EntityCategory.Club, Uid = 680, DbIndex = 5 };
            var fClubRep = new FieldRecord { OwnerSession = clubSession, SectionGroup = "Sections", PathLabel = "Chung", Name = "Danh tiếng hiện tại", Kind = "number", Value = "8150" };
            Check(!engine.TryWriteField(fClubRep, "9000", out var gClub) && !gClub.Written, "Club entity safely falls back to Native Bridge");
            Equal(0, mem.WriteOps, "Club fallback wrote 0 bytes");
        }

        private static void TestDirectRamBatchMultiPersonAndModes()
        {
            // 1. RefKey parser checks
            Check(HybridRamEngine.TryParseRefKeyPerson("p_43124203_db_14340", out long u1, out int d1) && u1 == 43124203 && d1 == 14340, "TryParseRefKeyPerson parses p_uid_db_idx");
            Check(HybridRamEngine.TryParseRefKeyPerson("p_43124203", out long u2, out int d2) && u2 == 43124203 && d2 == -1, "TryParseRefKeyPerson parses p_uid without dbIdx");
            Check(!HybridRamEngine.TryParseRefKeyPerson("club_680_db_12", out _, out _), "TryParseRefKeyPerson rejects club refKey");

            // 2. Request JSON parser check
            string sampleBody = "{\"edits\":[{\"key\":\"k1\",\"refKey\":\"p_1001_db_2\",\"name\":\"Năng lực hiện tại\",\"value\":\"180\",\"mode\":\"set\"},{\"key\":\"k2\",\"uid\":1002,\"name\":\"Đàm phán\",\"value\":\"20\"}]}";
            Check(HybridRamEngine.TryParseDirectBatchRequest(sampleBody, out var parsed, out string pErr) && parsed.Count == 2, "TryParseDirectBatchRequest parses 2 items", pErr);
            Equal("k1", parsed[0].Key, "Batch item 0 key");
            Equal("p_1001_db_2", parsed[0].RefKey, "Batch item 0 refKey");
            Equal("set", parsed[0].Mode, "Batch item 0 mode");
            Equal(1002L, parsed[1].Uid, "Batch item 1 numeric uid");
            Equal("set", parsed[1].Mode, "Batch item 1 defaults to set mode");

            // 3. Build synthetic RAM DB with Player (idx=2, uid=1001), AI Staff (idx=4, uid=1002), Human Manager (idx=6, uid=1003)
            var mem = new SyntheticRamAccessor();
            const long ModBase = 0x180000000L;
            const uint DbRva = 0x10000U;
            const int PersonTblOff = 0x68;
            const int VecOff = 0x80;
            const uint PersonTblVtRva = 0x2000U;
            const uint PlayingDataVtRva = 0x3000U;
            const uint ActualPlayerTdRva = 0x4000U;
            const uint ActualNonPlayerTdRva = 0x4100U;
            const uint HumanNonPlayerTdRva = 0x4200U;
            const uint PlayerAndNonPlayerTdRva = 0x4300U;

            mem.Allocate(ModBase, 0x20000);
            var personTablePtr = mem.Allocate(0x20000000L, 0x100);
            var vecPtr = mem.Allocate(0x20010000L, 0x20);
            var arrPtr = mem.Allocate(0x20020000L, 12 * 8);
            mem.PutInt64(new IntPtr(ModBase + DbRva + PersonTblOff), personTablePtr.ToInt64());
            mem.PutInt64(personTablePtr, ModBase + PersonTblVtRva);
            mem.PutInt64(new IntPtr(personTablePtr.ToInt64() + VecOff), vecPtr.ToInt64());
            mem.PutInt64(vecPtr, arrPtr.ToInt64());
            mem.PutInt64(new IntPtr(vecPtr.ToInt64() + 8), arrPtr.ToInt64() + 12 * 8);

            // Player (dbIdx=2, uid=1001)
            var apFull = mem.Allocate(0x30000000L, 0x320);
            var apPerson = new IntPtr(apFull.ToInt64() + 0x288);
            var apCol = mem.Allocate(0x21000000L, 32);
            var apVtMeta = mem.Allocate(0x21001000L, 32);
            mem.PutInt32(apCol, 1);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 4), 0x288);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 12), (int)ActualPlayerTdRva);
            mem.PutInt64(apVtMeta, apCol.ToInt64());
            mem.PutInt64(apPerson, apVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(apPerson.ToInt64() + 0x08), 2);
            mem.PutInt32(new IntPtr(apPerson.ToInt64() + 0x0C), 1001);
            mem.PutInt64(new IntPtr(apFull.ToInt64() + 0x148), ModBase + PlayingDataVtRva);
            mem.PutByteRaw(new IntPtr(apFull.ToInt64() + 0x278), 0x80);
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x25C), 8500); // Condition
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x258), 9200); // Sharpness
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x25A), 350);  // Fatigue
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x264), 150);  // CA
            mem.PutInt16Raw(new IntPtr(apFull.ToInt64() + 0x266), 170);  // PA
            mem.PutByteRaw(new IntPtr(apFull.ToInt64() + 0x150 + 22), 75); // Passing = 15
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 2 * 8), apPerson.ToInt64());

            // AI Staff (dbIdx=4, uid=1002, subObjOffset=0x100)
            var stFull = mem.Allocate(0x31000000L, 0x200);
            var stPerson = new IntPtr(stFull.ToInt64() + 0x100);
            var stCol = mem.Allocate(0x21002000L, 32);
            var stVtMeta = mem.Allocate(0x21003000L, 32);
            mem.PutInt32(stCol, 1);
            mem.PutInt32(new IntPtr(stCol.ToInt64() + 4), 0x100);
            mem.PutInt32(new IntPtr(stCol.ToInt64() + 12), (int)ActualNonPlayerTdRva);
            mem.PutInt64(stVtMeta, stCol.ToInt64());
            mem.PutInt64(stPerson, stVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(stPerson.ToInt64() + 0x08), 4);
            mem.PutInt32(new IntPtr(stPerson.ToInt64() + 0x0C), 1002);
            mem.PutByteRaw(new IntPtr(stFull.ToInt64() + 0xEB), 1);
            mem.PutByteRaw(new IntPtr(stFull.ToInt64() + 0x32), 65); // Attacking = 13
            mem.PutByteRaw(new IntPtr(stFull.ToInt64() + 0x41), 60); // Negotiating = 12 (editable on AI Staff!)
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 4 * 8), stPerson.ToInt64());

            // Human Manager (dbIdx=6, uid=1003, subObjOffset=0x440)
            var hmFull = mem.Allocate(0x32000000L, 0x500);
            var hmPerson = new IntPtr(hmFull.ToInt64() + 0x440);
            var hmCol = mem.Allocate(0x21004000L, 32);
            var hmVtMeta = mem.Allocate(0x21005000L, 32);
            mem.PutInt32(hmCol, 1);
            mem.PutInt32(new IntPtr(hmCol.ToInt64() + 4), 0x440);
            mem.PutInt32(new IntPtr(hmCol.ToInt64() + 12), (int)HumanNonPlayerTdRva);
            mem.PutInt64(hmVtMeta, hmCol.ToInt64());
            mem.PutInt64(hmPerson, hmVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(hmPerson.ToInt64() + 0x08), 6);
            mem.PutInt32(new IntPtr(hmPerson.ToInt64() + 0x0C), 1003);
            mem.PutByteRaw(new IntPtr(hmFull.ToInt64() + 0xEB), 1);
            mem.PutByteRaw(new IntPtr(hmFull.ToInt64() + 0x41), 0); // Locked-zero Negotiating
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 6 * 8), hmPerson.ToInt64());

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(ModBase), new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)ModBase,
                DatabaseInstanceRva = DbRva,
                PersonTableOffset = PersonTblOff,
                PersonTableVecOffset = VecOff,
                PersonDbTableVtableRva = PersonTblVtRva,
                PlayingDataVtableRva = PlayingDataVtRva,
                ActualPlayerTypeDescRva = ActualPlayerTdRva,
                ActualNonPlayerTypeDescRva = ActualNonPlayerTdRva,
                HumanNonPlayerTypeDescRva = HumanNonPlayerTdRva,
                PlayerAndNonPlayerTypeDescRva = PlayerAndNonPlayerTdRva
            });

            // UID-only reverse lookup
            Check(engine.TryFindPersonDbIdxByUid(1002, out int foundStaffIdx) && foundStaffIdx == 4, "TryFindPersonDbIdxByUid finds AI Staff idx=4");

            var batch = new List<RamDirectBatchRequestItem>
            {
                // 0: set Condition 8500 -> 10000 via refKey
                new RamDirectBatchRequestItem { Key = "cond_set", RefKey = "p_1001_db_2", Name = "Thể trạng chung", Value = "10000", Mode = "set" },
                // 1: enforce_min Sharpness 9200 vs 9000 -> SKIPPED (already >= 9000)
                new RamDirectBatchRequestItem { Key = "sharp_skip", RefKey = "p_1001_db_2", Name = "Độ bén trận đấu", Value = "9000", Mode = "enforce_min" },
                // 2: enforce_max Fatigue 350 vs 0 -> WRITTEN to 0
                new RamDirectBatchRequestItem { Key = "fat_cap", RefKey = "p_1001_db_2", Name = "Mệt mỏi", Value = "0", Mode = "enforce_max" },
                // 3: read CA (no write!)
                new RamDirectBatchRequestItem { Key = "ca_read", RefKey = "p_1001_db_2", Name = "Năng lực hiện tại", Mode = "read" },
                // 4: UID-only AI Staff Attacking 13 -> 20 + Negotiating 12 -> 19 (allowed on AI Staff!)
                new RamDirectBatchRequestItem { Key = "staff_atk", Uid = 1002, Name = "Coaching Attacking", Value = "20", Mode = "set" },
                new RamDirectBatchRequestItem { Key = "staff_neg", Uid = 1002, Name = "Đàm phán", Value = "19", Mode = "set" },
                // 6: Human Manager locked-zero Negotiating -> write_rejected (0 bytes written!)
                new RamDirectBatchRequestItem { Key = "hm_neg_lock", RefKey = "p_1003_db_6", Name = "Đàm phán", Value = "20", Mode = "set" },
                // 7: ExpectedPrev mismatch -> fallbackNeeded
                new RamDirectBatchRequestItem { Key = "prev_mismatch", RefKey = "p_1001_db_2", Name = "Chuyền bóng", Value = "20", ExpectedPrev = "12", Mode = "set" },
                // 8: Non-RAM Wage field -> fallbackNeeded
                new RamDirectBatchRequestItem { Key = "wage_fb", RefKey = "p_1001_db_2", Name = "Lương", Value = "50000", Mode = "set" },
                // 9: Club refKey -> fallbackNeeded
                new RamDirectBatchRequestItem { Key = "club_fb", RefKey = "club_680_db_1", Name = "Danh tiếng hiện tại", Value = "9000", Mode = "set" }
            };

            var summary = engine.ExecuteDirectBatch(batch);
            Check(summary.Ok, "Direct batch summary.Ok");
            Equal(10, summary.Total, "Direct batch total == 10");
            Equal(4, summary.Applied, "Direct batch applied == 4 (cond, fatigue, staff_atk, staff_neg)");
            Equal(1, summary.Skipped, "Direct batch skipped == 1 (sharpness enforce_min)");
            Equal(3, summary.FallbackNeeded, "Direct batch fallbackNeeded == 3 (prev_mismatch, wage, club)");
            Check(summary.WrittenUids.Contains(1001) && summary.WrittenUids.Contains(1002) && !summary.WrittenUids.Contains(1003), "WrittenUids contains player + AI staff, NOT human manager");

            // Verify raw RAM bytes & outcomes
            Equal((short)10000, mem.ReadInt16(new IntPtr(apFull.ToInt64() + 0x25C)), "Condition written to 10000");
            Equal((short)9200, mem.ReadInt16(new IntPtr(apFull.ToInt64() + 0x258)), "Sharpness untouched (skipped)");
            Equal((short)0, mem.ReadInt16(new IntPtr(apFull.ToInt64() + 0x25A)), "Fatigue capped to 0");
            Equal("150", summary.Results[3].Value, "Read mode returned live CA=150");
            Check(!summary.Results[3].Written && summary.Results[3].Ok, "Read mode Ok && !Written");
            Equal((byte)100, mem.ReadByte(new IntPtr(stFull.ToInt64() + 0x32)), "AI Staff Attacking written to 20 (raw 100)");
            Equal((byte)95, mem.ReadByte(new IntPtr(stFull.ToInt64() + 0x41)), "AI Staff Negotiating written to 19 (raw 95)");
            Equal((byte)0, mem.ReadByte(new IntPtr(hmFull.ToInt64() + 0x41)), "Human Manager Negotiating untouched (0)");
            Equal("write_rejected", summary.Results[6].Code, "Human Manager locked-zero returns write_rejected");
            Check(!summary.Results[6].FallbackNeeded, "Human Manager write_rejected does NOT trigger fallback");
            Equal((byte)75, mem.ReadByte(new IntPtr(apFull.ToInt64() + 0x150 + 22)), "ExpectedPrev mismatch left Passing untouched at 15");

            string json = HybridRamEngine.SerializeDirectBatchJson(summary);
            Check(json.Contains("\"engine\":\"ram\"") && json.Contains("\"applied\":4") && json.Contains("\"write_rejected\""), "SerializeDirectBatchJson emits expected payload");

            // Verify enforce_exact: skips when RAM already equals target (0 writes) and writes when drifted!
            var exactBatch = new List<RamDirectBatchRequestItem>
            {
                new RamDirectBatchRequestItem { Key = "cond_same", RefKey = "p_1001_db_2", Name = "Thể trạng chung", Value = "10000", Mode = "enforce_exact" },
                new RamDirectBatchRequestItem { Key = "pass_drift", RefKey = "p_1001_db_2", Name = "Chuyền bóng", Value = "18", Mode = "enforce_exact" }
            };
            var exactSummary = engine.ExecuteDirectBatch(exactBatch);
            Check(exactSummary.Ok, "enforce_exact batch Ok");
            Equal(1, exactSummary.Skipped, "enforce_exact skipped unchanged Condition=10000");
            Equal(1, exactSummary.Applied, "enforce_exact applied drifted Passing 15 -> 18");
            Check(exactSummary.Results[0].Skipped && !exactSummary.Results[0].Written, "enforce_exact unchanged result marked Skipped");
            Check(exactSummary.Results[1].Written && exactSummary.Results[1].Value == "18", "enforce_exact drifted result written to 18");
            Equal((byte)90, mem.ReadByte(new IntPtr(apFull.ToInt64() + 0x150 + 22)), "enforce_exact Passing written to scaled 90 (18)");

            // Verify raw-byte decay cushion top-up: Passing eroded to raw 88 (still decodes to 18, 1 tick above 87->17)
            // -> BOTH enforce_exact and enforce_min silently top raw byte back up to 90 while keeping Skipped=true!
            IntPtr passAddr = new IntPtr(apFull.ToInt64() + 0x150 + 22);
            mem.PutByteRaw(passAddr, 88);
            var cushionExact = engine.ExecuteDirectBatch(new List<RamDirectBatchRequestItem>
            {
                new RamDirectBatchRequestItem { Key = "pass_c1", RefKey = "p_1001_db_2", Name = "Chuyền bóng", Value = "18", Mode = "enforce_exact" }
            });
            Check(cushionExact.Results[0].Skipped && !cushionExact.Results[0].Written, "enforce_exact raw cushion top-up stays Skipped (no false toast)");
            Equal((byte)90, mem.ReadByte(passAddr), "enforce_exact topped eroded raw 88 back up to 90");

            mem.PutByteRaw(passAddr, 88);
            var cushionMin = engine.ExecuteDirectBatch(new List<RamDirectBatchRequestItem>
            {
                new RamDirectBatchRequestItem { Key = "pass_c2", RefKey = "p_1001_db_2", Name = "Chuyền bóng", Value = "18", Mode = "enforce_min" }
            });
            Check(cushionMin.Results[0].Skipped && !cushionMin.Results[0].Written, "enforce_min raw cushion top-up stays Skipped");
            Equal((byte)90, mem.ReadByte(passAddr), "enforce_min topped eroded raw 88 back up to 90");
        }

        private static void TestRamTurboWorldScanners()
        {
            // Verify Bindable attribute map lookups
            Check(RamTurboScanner.TryGetBindableAttrSpec("AttributeFinishing", false, out var finSpec) && finSpec.Offset == 0x150 + 17, "Bindable AttributeFinishing -> PLAYING_DATA[17]");
            Check(RamTurboScanner.TryGetBindableAttrSpec("AttributeMovement", false, out var otbSpec) && otbSpec.Offset == 0x150 + 21, "Bindable AttributeMovement -> PLAYING_DATA[21]");
            Check(RamTurboScanner.TryGetBindableAttrSpec("AttributeTendencyToPunch", false, out var punchSpec) && punchSpec.Offset == 0x150 + 48, "Bindable AttributeTendencyToPunch -> PLAYING_DATA[48]");
            Check(RamTurboScanner.TryGetBindableAttrSpec("CoachingAttacking", true, out var cAtkSpec) && cAtkSpec.Offset == 0x32, "Bindable CoachingAttacking -> np+0x32");
            Check(RamTurboScanner.TryGetBindableAttrSpec("PeopleManagement", true, out var pmSpec) && pmSpec.Offset == 0x2E, "Bindable PeopleManagement -> np+0x2E");
            Check(RamTurboScanner.TryGetBindableAttrSpec("WorkingWithYoungster", true, out var wwySpec) && wwySpec.Offset == 0x1C, "Bindable WorkingWithYoungster -> np+0x1C");

            // Build synthetic 4-person world:
            // [0] Wonderkid ST (uid=5001, CA=125, PA=185, ST=20, Fin=17, Pace=18, Cons=16, Inj=6, Prof=18)
            // [1] Veteran AMC  (uid=5002, CA=178, PA=178, AMC=20, Pass=18, Vision=18, Fin=15, Prof=16)
            // [2] Elite GK     (uid=5003, CA=165, PA=172, GK=20, Reflex=18, Handling=17, Prof=15)
            // [3] Top Coach    (uid=5004, CA=175, PA=185, ActualNonPlayer, Attacking=19, Det=18)
            var mem = new SyntheticRamAccessor();
            const long ModBase = 0x180000000L;
            const uint DbRva = 0x10000U;
            const int PersonTblOff = 0x68;
            const int VecOff = 0x80;
            const uint PersonTblVtRva = 0x2000U;
            const uint PlayingDataVtRva = 0x3000U;
            const uint ActualPlayerTdRva = 0x4000U;
            const uint ActualNonPlayerTdRva = 0x4100U;
            const uint HumanNonPlayerTdRva = 0x4200U;
            const uint PlayerAndNonPlayerTdRva = 0x4300U;

            mem.Allocate(ModBase, 0x20000);
            var personTablePtr = mem.Allocate(0x20000000L, 0x100);
            var vecPtr = mem.Allocate(0x20010000L, 0x20);
            var arrPtr = mem.Allocate(0x20020000L, 4 * 8);
            mem.PutInt64(new IntPtr(ModBase + DbRva + PersonTblOff), personTablePtr.ToInt64());
            mem.PutInt64(personTablePtr, ModBase + PersonTblVtRva);
            mem.PutInt64(new IntPtr(personTablePtr.ToInt64() + VecOff), vecPtr.ToInt64());
            mem.PutInt64(vecPtr, arrPtr.ToInt64());
            mem.PutInt64(new IntPtr(vecPtr.ToInt64() + 8), arrPtr.ToInt64() + 4 * 8);

            var apCol = mem.Allocate(0x21000000L, 32);
            var apVtMeta = mem.Allocate(0x21001000L, 32);
            mem.PutInt32(apCol, 1);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 4), 0x288);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 12), (int)ActualPlayerTdRva);
            mem.PutInt64(apVtMeta, apCol.ToInt64());
            long apVt = apVtMeta.ToInt64() + 8;

            var stCol = mem.Allocate(0x21002000L, 32);
            var stVtMeta = mem.Allocate(0x21003000L, 32);
            mem.PutInt32(stCol, 1);
            mem.PutInt32(new IntPtr(stCol.ToInt64() + 4), 0x100);
            mem.PutInt32(new IntPtr(stCol.ToInt64() + 12), (int)ActualNonPlayerTdRva);
            mem.PutInt64(stVtMeta, stCol.ToInt64());
            long stVt = stVtMeta.ToInt64() + 8;

            Func<long, int, int, short, short, short, byte, IntPtr> addPlayer = (baseAddr, idx, uid, ca, pa, wRep, prof) =>
            {
                var full = mem.Allocate(baseAddr, 0x320);
                var per = new IntPtr(full.ToInt64() + 0x288);
                mem.PutInt64(per, apVt);
                mem.PutInt32(new IntPtr(per.ToInt64() + 0x08), idx);
                mem.PutInt32(new IntPtr(per.ToInt64() + 0x0C), uid);
                mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x74), prof);
                mem.PutInt64(new IntPtr(full.ToInt64() + 0x148), ModBase + PlayingDataVtRva);
                mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x278), 0x80);
                mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x262), wRep);
                mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x264), ca);
                mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x266), pa);
                // Baseline outfield attrs = 10 (raw 50)
                for (int a = 15; a < 69; a++)
                    mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + a), 50);
                mem.PutInt64(new IntPtr(arrPtr.ToInt64() + idx * 8), per.ToInt64());
                return full;
            };

            var p0 = addPlayer(0x30000000L, 0, 5001, 125, 185, 5200, 18);
            mem.PutByteRaw(new IntPtr(p0.ToInt64() + 0x150 + 12), 20); // ST
            mem.PutByteRaw(new IntPtr(p0.ToInt64() + 0x150 + 17), 85); // Finishing = 17
            mem.PutByteRaw(new IntPtr(p0.ToInt64() + 0x150 + 53), 90); // Pace = 18
            mem.PutByteRaw(new IntPtr(p0.ToInt64() + 0x150 + 59), 80); // Consistency = 16
            mem.PutByteRaw(new IntPtr(p0.ToInt64() + 0x150 + 63), 30); // InjuryProneness = 6

            var p1 = addPlayer(0x31000000L, 1, 5002, 178, 178, 8600, 16);
            mem.PutByteRaw(new IntPtr(p1.ToInt64() + 0x150 + 10), 20); // AMC
            mem.PutByteRaw(new IntPtr(p1.ToInt64() + 0x150 + 22), 90); // Passing = 18
            mem.PutByteRaw(new IntPtr(p1.ToInt64() + 0x150 + 25), 90); // Vision = 18
            mem.PutByteRaw(new IntPtr(p1.ToInt64() + 0x150 + 17), 75); // Finishing = 15

            var p2 = addPlayer(0x32000000L, 2, 5003, 165, 172, 7200, 15);
            mem.PutByteRaw(new IntPtr(p2.ToInt64() + 0x150 + 0), 20);  // GK
            mem.PutByteRaw(new IntPtr(p2.ToInt64() + 0x150 + 36), 90); // Reflexes = 18
            mem.PutByteRaw(new IntPtr(p2.ToInt64() + 0x150 + 26), 85); // Handling = 17

            var s3 = mem.Allocate(0x33000000L, 0x200);
            var s3Per = new IntPtr(s3.ToInt64() + 0x100);
            mem.PutInt64(s3Per, stVt);
            mem.PutInt32(new IntPtr(s3Per.ToInt64() + 0x08), 3);
            mem.PutInt32(new IntPtr(s3Per.ToInt64() + 0x0C), 5004);
            mem.PutByteRaw(new IntPtr(s3Per.ToInt64() + 0x74), 19);
            mem.PutByteRaw(new IntPtr(s3.ToInt64() + 0xEB), 1);
            mem.PutByteRaw(new IntPtr(s3.ToInt64() + 0x32), 95); // Attacking = 19
            mem.PutByteRaw(new IntPtr(s3.ToInt64() + 0x1D), 90); // Determination = 18
            mem.PutInt16Raw(new IntPtr(s3.ToInt64() + 0xDA), 175);
            mem.PutInt16Raw(new IntPtr(s3.ToInt64() + 0xDC), 185);
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 3 * 8), s3Per.ToInt64());

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(ModBase), new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)ModBase,
                DatabaseInstanceRva = DbRva,
                PersonTableOffset = PersonTblOff,
                PersonTableVecOffset = VecOff,
                PersonDbTableVtableRva = PersonTblVtRva,
                PlayingDataVtableRva = PlayingDataVtRva,
                ActualPlayerTypeDescRva = ActualPlayerTdRva,
                ActualNonPlayerTypeDescRva = ActualNonPlayerTdRva,
                HumanNonPlayerTypeDescRva = HumanNonPlayerTdRva,
                PlayerAndNonPlayerTypeDescRva = PlayerAndNonPlayerTdRva
            });

            // 1. Smart Scout: Wonderkid (MaxAge=21 youth scoring ranks PA=185 gap=60 ABOVE Veteran CA=178 PA=178)
            var wkScan = RamTurboScanner.ScanSmartScoutCandidates(engine, new ScoutFilterCriteria { MinPa = 170, MaxAge = 21 }, 20);
            Check(wkScan.Ok && wkScan.TotalPeopleScanned == 4 && wkScan.Candidates.Count == 3, "Youth SmartScout scanned all 4 & matched 3 high-PA players");
            Equal(5001L, wkScan.Candidates[0].Uid, "Youth SmartScout ranks Wonderkid ST (PA 185, gap 60) #1 ahead of Veteran");

            // 2. Smart Scout: Position AMC
            var amcScan = RamTurboScanner.ScanSmartScoutCandidates(engine, new ScoutFilterCriteria { Position = "AMC" }, 20);
            Equal(1, amcScan.Candidates.Count, "Position=AMC matched 1 player");
            Equal(5002L, amcScan.Candidates[0].Uid, "Position=AMC matched Veteran AMC");

            // 3. Smart Scout: Role GK
            var gkScan = RamTurboScanner.ScanSmartScoutCandidates(engine, new ScoutFilterCriteria { Role = "gk" }, 20);
            Equal(1, gkScan.Candidates.Count, "Role=gk matched 1 player");
            Equal(5003L, gkScan.Candidates[0].Uid, "Role=gk matched Elite GK");

            // 4. Smart Scout: Hidden attrs (Consistency >= 15, InjuryProneness <= 8, Professionalism >= 17)
            var hiddenScan = RamTurboScanner.ScanSmartScoutCandidates(engine, new ScoutFilterCriteria { MinConsistency = 15, MaxInjuryProneness = 8, MinProfessionalism = 17 }, 20);
            Equal(1, hiddenScan.Candidates.Count, "Hidden attr filter matched 1 player");
            Equal(5001L, hiddenScan.Candidates[0].Uid, "Hidden attr filter matched Wonderkid ST");

            // 5. Smart Scout: Staff role + AttrFilter Attacking >= 18
            var staffScan = RamTurboScanner.ScanSmartScoutCandidates(engine, new ScoutFilterCriteria
            {
                Role = "staff",
                AttrFilters = new List<(string attr, int minVal, bool isPlayerAttr)> { ("CoachingAttacking", 18, false) }
            }, 20);
            Equal(1, staffScan.Candidates.Count, "Staff scan + Attacking>=18 matched 1 coach");
            Equal(5004L, staffScan.Candidates[0].Uid, "Staff scan matched Top Coach");

            // 6. Similar Players: Outfield source excludes self & GK; GK source excludes outfield
            var simOutfield = RamTurboScanner.ScanSimilarCandidates(engine, 1, 5002, 150, 10);
            Check(simOutfield.Ok && simOutfield.TotalPeopleScanned == 4, "Similar outfield scanned all 4");
            Equal(1, simOutfield.Candidates.Count, "Similar outfield returned only the other outfield player (excluded self & GK)");
            Equal(5001L, simOutfield.Candidates[0].Uid, "Similar outfield matched Wonderkid ST");

            var simGk = RamTurboScanner.ScanSimilarCandidates(engine, 2, 5003, 150, 10);
            Check(simGk.Ok && simGk.Candidates.Count == 0, "Similar GK excluded self and all outfield players");

            // 7. Bargains Scanner: excludes Staff, includes high-PA players ranked cleanly
            var bargScan = RamTurboScanner.ScanBargainCandidates(engine, 175, 10);
            Check(bargScan.Ok && bargScan.TotalPeopleScanned == 4, "Bargains scanned all 4");
            Equal(2, bargScan.Candidates.Count, "Bargains minPa=175 matched 2 players (excluded GK 172 & Coach)");
            Equal(5001L, bargScan.Candidates[0].Uid, "Bargains ranks Wonderkid ST (PA 185, gap 60) #1");

            // 8. RamReadRegionCache: MRU + sorted binary search + cross-region boundary merging + non-readable rejection
            var rCache = new RamReadRegionCache(mem, (IntPtr a, out long rs, out long re) =>
            {
                long v = a.ToInt64();
                if (v >= 0x100000L && v < 0x200000L) { rs = 0x100000L; re = 0x200000L; return true; }
                if (v >= 0x200000L && v < 0x300000L) { rs = 0x200000L; re = 0x300000L; return true; }
                if (v >= 0x500000L && v < 0x600000L) { rs = 0x500000L; re = 0x600000L; return true; }
                rs = 0; re = 0; return false;
            });
            Check(rCache.IsReadable(new IntPtr(0x100010L), 0x80), "RegionCache hit region 1");
            Equal(1, rCache.SyscallCount, "RegionCache 1st query triggers 1 syscall");
            for (int k = 0; k < 50; k++)
                Check(rCache.IsReadable(new IntPtr(0x100000L + k * 0x100), 0x80), $"RegionCache MRU hit #{k}");
            Equal(1, rCache.SyscallCount, "RegionCache 50 intra-region reads triggered 0 additional syscalls");
            Check(rCache.IsReadable(new IntPtr(0x1FFFC0L), 0x80), "RegionCache handles cross-boundary adjacent regions");
            Equal(2, rCache.SyscallCount, "RegionCache merged adjacent region with only 1 new syscall");
            Check(rCache.IsReadable(new IntPtr(0x500020L), 0x40), "RegionCache hit non-adjacent region 3");
            Equal(3, rCache.SyscallCount, "RegionCache queried region 3 once");
            Check(rCache.IsReadable(new IntPtr(0x1FFFC0L), 0x80), "RegionCache merged span stays cached after region 3");
            Equal(3, rCache.SyscallCount, "RegionCache binary search hit with 0 extra syscalls");
            Check(!rCache.IsReadable(new IntPtr(0x380000L), 0x40), "RegionCache rejects unmapped hole");
            Check(!rCache.IsReadable(new IntPtr(0x2FFFC0L), 0x80), "RegionCache rejects span crossing into unmapped hole");
        }

        private static void TestV630CircuitBreakerQuarantineAndRamReaders()
        {
            var mem = new SyntheticRamAccessor();
            const long ModBase = 0x180000000L;
            const uint DbRva = 0x10000U;
            const int PersonTblOff = 0x68;
            const int VecOff = 0x80;
            const uint PersonTblVtRva = 0x2000U;
            const uint PlayingDataVtRva = 0x3000U;
            const uint ActualPlayerTdRva = 0x4000U;
            const uint ActualNonPlayerTdRva = 0x4100U;
            const uint HumanNonPlayerTdRva = 0x4200U;
            const uint PlayerAndNonPlayerTdRva = 0x4300U;

            mem.Allocate(ModBase, 0x20000);
            var personTablePtr = mem.Allocate(0x20000000L, 0x100);
            var vecPtr = mem.Allocate(0x20010000L, 0x20);
            var arrPtr = mem.Allocate(0x20020000L, 4 * 8);
            mem.PutInt64(new IntPtr(ModBase + DbRva + PersonTblOff), personTablePtr.ToInt64());
            mem.PutInt64(personTablePtr, ModBase + PersonTblVtRva);
            mem.PutInt64(new IntPtr(personTablePtr.ToInt64() + VecOff), vecPtr.ToInt64());
            mem.PutInt64(vecPtr, arrPtr.ToInt64());
            mem.PutInt64(new IntPtr(vecPtr.ToInt64() + 8), arrPtr.ToInt64() + 4 * 8);

            var apCol = mem.Allocate(0x21000000L, 32);
            var apVtMeta = mem.Allocate(0x21001000L, 32);
            mem.PutInt32(apCol, 1);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 4), 0x288);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 12), (int)ActualPlayerTdRva);
            mem.PutInt64(apVtMeta, apCol.ToInt64());

            var full = mem.Allocate(0x30000000L, 0x320);
            var per = new IntPtr(full.ToInt64() + 0x288);
            mem.PutInt64(per, apVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(per.ToInt64() + 0x08), 1);
            mem.PutInt32(new IntPtr(per.ToInt64() + 0x0C), 777001);
            // 8 Personality bytes at PERSON+0x70..0x77
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x70), 14); // Adaptability
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x71), 17); // Ambition
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x72), 16); // Loyalty
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x73), 18); // Pressure
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x74), 19); // Professionalism
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x75), 15); // Sportsmanship
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x76), 13); // Temperament
            mem.PutByteRaw(new IntPtr(per.ToInt64() + 0x77), 4);  // Controversy

            mem.PutInt64(new IntPtr(full.ToInt64() + 0x148), ModBase + PlayingDataVtRva);
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x278), 0x80); // scaled 1..100
            for (int posI = 0; posI < 15; posI++)
                mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + posI), 1); // baseline unplayable
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 2), 20);  // DL = 20 (Natural)
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 3), 15);  // DC = 15 (Accomplished)
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 13), 18); // WBL = 18 (Natural)
            for (int a = 15; a < 69; a++)
                mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + a), 60); // baseline 12
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 39), 20 * 5); // LeftFoot = 20
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 40), 7 * 5);  // RightFoot = 7
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 17), 85); // Finishing = 17
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 22), 95); // Passing = 19
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 53), 90); // Pace = 18
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 55), 16 * 5); // Leadership = 16
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 66), 20 * 5); // Determination = 20
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 59), 17 * 5); // Consistency = 17
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 62), 18 * 5); // ImportantMatches = 18
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 63), 5 * 5);  // InjuryProneness = 5
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x22E), 182);  // Height
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x258), 9400); // Sharpness
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x25A), -120); // Fatigue
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x25C), 9800); // Condition
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x264), 172);  // CA
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x266), 188);  // PA
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x26C), 19);    // Morale
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 1 * 8), per.ToInt64());

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(ModBase), new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)ModBase,
                DatabaseInstanceRva = DbRva,
                PersonTableOffset = PersonTblOff,
                PersonTableVecOffset = VecOff,
                PersonDbTableVtableRva = PersonTblVtRva,
                PlayingDataVtableRva = PlayingDataVtRva,
                ActualPlayerTypeDescRva = ActualPlayerTdRva,
                ActualNonPlayerTypeDescRva = ActualNonPlayerTdRva,
                HumanNonPlayerTypeDescRva = HumanNonPlayerTdRva,
                PlayerAndNonPlayerTypeDescRva = PlayerAndNonPlayerTdRva
            });

            // 1. Tactics Bulk RAM Reader (47 visible attrs + scalars)
            Check(engine.TryReadPlayerTacticsRam(1, 777001, out var tacSnap) && tacSnap != null, "TryReadPlayerTacticsRam succeeds");
            Equal(172, tacSnap.Ca, "Tactics RAM CA");
            Equal(188, tacSnap.Pa, "Tactics RAM PA");
            Equal(9800, tacSnap.Condition, "Tactics RAM Condition");
            Equal(9400, tacSnap.Sharpness, "Tactics RAM Sharpness");
            Equal(-120, tacSnap.Fatigue, "Tactics RAM Fatigue");
            Equal(19, tacSnap.Morale, "Tactics RAM Morale");
            Equal(182, tacSnap.Height, "Tactics RAM Height");
            Check(tacSnap.Attrs != null && tacSnap.Attrs.Count == 47, $"Tactics RAM Attrs count == 47 (got {tacSnap.Attrs?.Count})");
            Equal(17, tacSnap.Attrs["finishing"], "Tactics RAM finishing == 17");
            Equal(19, tacSnap.Attrs["passing"], "Tactics RAM passing == 19");
            Equal(18, tacSnap.Attrs["pace"], "Tactics RAM pace == 18");
            Equal(20, tacSnap.Attrs["determination"], "Tactics RAM determination == 20");
            Equal(20, tacSnap.LeftFoot, "Tactics RAM LeftFoot == 20");
            Equal(7, tacSnap.RightFoot, "Tactics RAM RightFoot == 7");
            Check(tacSnap.PositionRatings != null && tacSnap.PositionRatings.Count == 15, $"Tactics RAM PositionRatings count == 15 (got {tacSnap.PositionRatings?.Count})");
            Equal(20, tacSnap.PositionRatings["DL"], "Tactics RAM pos DL == 20");
            Equal(15, tacSnap.PositionRatings["DC"], "Tactics RAM pos DC == 15");
            Equal(18, tacSnap.PositionRatings["WBL"], "Tactics RAM pos WBL == 18");
            Equal(1, tacSnap.PositionRatings["DR"], "Tactics RAM pos DR == 1");

            // 2. Dynamics Bulk RAM Reader (8 personality bytes + hidden + mental + scalars)
            Check(engine.TryReadPlayerDynamicsRam(-1, 777001, out var dynSnap) && dynSnap != null, "TryReadPlayerDynamicsRam succeeds with uid-only lookup");
            Equal(14, dynSnap.Adaptability, "Dynamics RAM Adaptability");
            Equal(17, dynSnap.Ambition, "Dynamics RAM Ambition");
            Equal(16, dynSnap.Loyalty, "Dynamics RAM Loyalty");
            Equal(18, dynSnap.Pressure, "Dynamics RAM Pressure");
            Equal(19, dynSnap.Professionalism, "Dynamics RAM Professionalism");
            Equal(15, dynSnap.Sportsmanship, "Dynamics RAM Sportsmanship");
            Equal(13, dynSnap.Temperament, "Dynamics RAM Temperament");
            Equal(4, dynSnap.Controversy, "Dynamics RAM Controversy");
            Equal(17, dynSnap.Consistency, "Dynamics RAM Consistency");
            Equal(18, dynSnap.ImportantMatches, "Dynamics RAM ImportantMatches");
            Equal(5, dynSnap.InjuryProneness, "Dynamics RAM InjuryProneness");
            Equal(20, dynSnap.Determination, "Dynamics RAM Determination");
            Equal(16, dynSnap.Leadership, "Dynamics RAM Leadership");

            // 2b. Vietnamese FM27 IGE aliases for Pressure ("Khả năng chịu áp lực") & Temperament ("Tính khí") resolve directly in RAM (no slow native fallback!)
            var viPers = engine.ExecuteDirectBatch(new[]
            {
                new RamDirectBatchRequestItem { Key = "vp1", RefKey = "p_777001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Thuộc tính > Chỉ số ẩn > Chỉ số ẩn > Chung", Name = "Khả năng chịu áp lực", Value = "16", Mode = "enforce_min" },
                new RamDirectBatchRequestItem { Key = "vp2", RefKey = "p_777001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Thuộc tính > Chỉ số ẩn > Chỉ số ẩn > Chung", Name = "Tính khí", Value = "17", Mode = "enforce_min" },
            });
            Check(viPers.FallbackNeeded == 0 && viPers.Results[0].Ok && viPers.Results[0].Skipped && viPers.Results[0].SpecKey == "pressure", "Vietnamese 'Khả năng chịu áp lực' resolves directly to RAM 'pressure'");
            Check(viPers.Results[1].Ok && viPers.Results[1].Written && viPers.Results[1].SpecKey == "temperament" && viPers.Results[1].Value == "17", "Vietnamese 'Tính khí' resolves & enforces directly via RAM 'temperament'");

            // 3. Per-Field Quarantine (2 consecutive pre_value_mismatch quarantines ONLY finishing)
            var bad1 = engine.ExecuteDirectBatch(new[]
            {
                new RamDirectBatchRequestItem { Key = "q1", RefKey = "p_777001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Kỹ thuật", Name = "Dứt điểm", Value = "20", ExpectedPrev = "10", Mode = "set" }
            });
            Check(bad1.FallbackNeeded == 1 && !engine.IsFieldQuarantined("finishing"), "1st mismatch does NOT quarantine finishing yet");

            var bad2 = engine.ExecuteDirectBatch(new[]
            {
                new RamDirectBatchRequestItem { Key = "q2", RefKey = "p_777001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Kỹ thuật", Name = "Dứt điểm", Value = "20", ExpectedPrev = "10", Mode = "set" }
            });
            Check(bad2.FallbackNeeded == 1 && engine.IsFieldQuarantined("finishing"), "2nd consecutive mismatch quarantines finishing");

            // Quarantined field short-circuits immediately with field_quarantined:finishing, while passing STILL works!
            mem.ResetWriteCount();
            var mixed = engine.ExecuteDirectBatch(new[]
            {
                new RamDirectBatchRequestItem { Key = "qf", RefKey = "p_777001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Kỹ thuật", Name = "Dứt điểm", Value = "20", Mode = "set" },
                new RamDirectBatchRequestItem { Key = "okp", RefKey = "p_777001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Kỹ thuật", Name = "Chuyền bóng", Value = "20", Mode = "set" }
            });
            Check(mixed.Results[0].FallbackNeeded && mixed.Results[0].Error.Contains("field_quarantined:finishing"), "Quarantined field short-circuits cleanly");
            Check(mixed.Results[1].Ok && mixed.Results[1].Written && mixed.Results[1].Value == "20", "Non-quarantined field still writes via RAM");
            Equal(1, mem.WriteOps, "Only 1 write op performed (0 bytes touched on quarantined field)");

            // Reset clears quarantine
            engine.ResetCircuitAndQuarantine();
            Check(!engine.IsFieldQuarantined("finishing") && engine.GetQuarantinedFieldsSnapshot().Length == 0, "ResetCircuitAndQuarantine clears quarantine");

            // 4. Global Circuit Breaker (3 consecutive structural vtable failures open circuit & flip IsReady = false)
            mem.PutInt64(new IntPtr(full.ToInt64() + 0x148), ModBase + 0xBEEFU); // corrupt PLAYING_DATA vtable
            for (int attempt = 1; attempt <= 2; attempt++)
            {
                Check(!engine.TryResolvePerson(1, 777001, out _, out _), $"Corrupt PLAYING_DATA vtable attempt {attempt} fails");
                Check(!engine.IsCircuitOpen && engine.IsReady, $"Circuit stays closed after {attempt} structural failures");
            }
            Check(!engine.TryResolvePerson(1, 777001, out _, out _), "3rd structural failure fails");
            Check(engine.IsCircuitOpen && !engine.IsReady, "3rd consecutive structural failure trips Global Circuit Breaker (IsReady == false)");

            string stJson = engine.BuildStatusFragmentJson();
            Check(stJson.Contains("\"circuitOpen\":true") && stJson.Contains("\"quarantineCount\":0"), "BuildStatusFragmentJson emits circuitOpen=true");

            // Restore vtable & reset circuit breaker
            mem.PutInt64(new IntPtr(full.ToInt64() + 0x148), ModBase + PlayingDataVtRva);
            engine.ResetCircuitAndQuarantine();
            Check(!engine.IsCircuitOpen && engine.IsReady, "ResetCircuitAndQuarantine restores IsReady == true");
            Check(engine.TryResolvePerson(1, 777001, out _, out _), "TryResolvePerson succeeds after reset");
        }

        private static void TestV631FortressSafetyGuards()
        {
            // 1. Strict CSRF Cross-Origin Guard
            Check(!CorsHelper.ShouldBlockCrossOrigin(null), "Null Origin allowed (Rust/curl/native)");
            Check(!CorsHelper.ShouldBlockCrossOrigin(""), "Empty Origin allowed");
            Check(!CorsHelper.ShouldBlockCrossOrigin("http://localhost:1420"), "localhost:1420 allowed");
            Check(!CorsHelper.ShouldBlockCrossOrigin("http://127.0.0.1:1420"), "127.0.0.1:1420 allowed");
            Check(!CorsHelper.ShouldBlockCrossOrigin("http://tauri.localhost"), "http://tauri.localhost allowed");
            Check(!CorsHelper.ShouldBlockCrossOrigin("https://tauri.localhost"), "https://tauri.localhost allowed");
            Check(!CorsHelper.ShouldBlockCrossOrigin("tauri://localhost"), "Tauri WebKit origin allowed");
            Check(CorsHelper.ShouldBlockCrossOrigin("tauri://localhost.example"), "Tauri origin suffix blocked");
            Check(CorsHelper.ShouldBlockCrossOrigin("tauri://localhost:1420"), "Tauri port blocked");
            Check(CorsHelper.ShouldBlockCrossOrigin("null"), "Opaque origin blocked");
            var portable = Plugin.GetCapabilities(false);
            Check(portable.Contains("batch_set"), "Portable Bridge retains managed batch updates");
            Check(!portable.Contains("hybrid_ram_turbo") && !portable.Any(c => c.StartsWith("ram_", StringComparison.Ordinal)),
                "Portable Bridge does not advertise Windows RAM features");
            Check(CorsHelper.ShouldBlockCrossOrigin("https://evil.example"), "https://evil.example blocked");
            Check(CorsHelper.ShouldBlockCrossOrigin("http://localhost.evil.com"), "http://localhost.evil.com blocked");
            Check(CorsHelper.ShouldBlockCrossOrigin("http://127.0.0.1.evil.com"), "http://127.0.0.1.evil.com blocked");
            Check(CorsHelper.ShouldBlockCrossOrigin("http://localhost:1420\r\nX-Bad: 1"), "CRLF header injection origin blocked");

            // 2. WriteSafetyGuard expectedSaveGuid check
            Check(!WriteSafetyGuard.TryExtractExpectedSaveGuid("{\"id\":\"f1\",\"value\":\"20\"}", out _), "Omitted expectedSaveGuid returns false");
            Check(WriteSafetyGuard.TryExtractExpectedSaveGuid("{\"id\":\"f1\",\"expectedSaveGuid\":12345}", out int parsedGuid) && parsedGuid == 12345, "Valid expectedSaveGuid extracted");
            Check(!WriteSafetyGuard.IsSaveGuidMismatch(12345, 12345), "Matching saveGuid allowed");
            Check(WriteSafetyGuard.IsSaveGuidMismatch(12345, 99999), "Mismatched saveGuid blocked");
            Check(WriteSafetyGuard.IsSaveGuidMismatch(12345, 0), "Active saveGuid=0 blocked when expectedSaveGuid provided");
            Check(!WriteSafetyGuard.IsSaveGuidMismatch(0, 99999), "expectedSaveGuid<=0 legacy client allowed");

            // 3. Signed Int32 Club Money Overflow Guard (±1.9B)
            Check(MoneyOverflowGuard.IsMoneyField("cash", "Balance"), "cash fieldKind detected as money");
            Check(MoneyOverflowGuard.IsMoneyField("number", "Transfer Budget"), "Transfer Budget detected as money");
            Check(MoneyOverflowGuard.IsMoneyField("number", "Ngân sách chuyển nhượng"), "VN Ngân sách chuyển nhượng detected as money");
            Check(!MoneyOverflowGuard.IsMoneyField("number", "Dứt điểm"), "Finishing is NOT a money field");
            Check(!MoneyOverflowGuard.TryDetectOverflow("cash", "Overall Balance", "1900000000", out _), "1.9B within safe limit");
            Check(!MoneyOverflowGuard.TryDetectOverflow("cash", "Overall Balance", "-1900000000", out _), "-1.9B within safe limit");
            Check(MoneyOverflowGuard.TryDetectOverflow("cash", "Overall Balance", "2500000000", out string overErr) && !string.IsNullOrEmpty(overErr), "2.5B blocked by Int32 guard");
            Check(MoneyOverflowGuard.TryDetectOverflow("cash", "Transfer Budget", "-2500000000", out _), "-2.5B blocked by Int32 guard");
            Check(MoneyOverflowGuard.TryDetectOverflow("number", "Ngân sách chuyển nhượng", "£2,200,000,000", out _), "Formatted £2.2B blocked by Int32 guard");
            Check(!MoneyOverflowGuard.TryDetectOverflow("number", "Dứt điểm", "2500000000", out _), "Non-money field ignored by MoneyOverflowGuard");

            // 4. HybridRamEngine RAM Write Kill-Switch (blocks writes with 0 bytes touched & 0 quarantine; keeps reads fast!)
            var mem = new SyntheticRamAccessor();
            const long ModBase = 0x180000000L;
            const uint DbRva = 0x10000U;
            const int PersonTblOff = 0x68;
            const int VecOff = 0x80;
            const uint PersonTblVtRva = 0x2000U;
            const uint PlayingDataVtRva = 0x3000U;
            const uint ActualPlayerTdRva = 0x4000U;

            mem.Allocate(ModBase, 0x20000);
            var personTablePtr = mem.Allocate(0x20000000L, 0x100);
            var vecPtr = mem.Allocate(0x20010000L, 0x20);
            var arrPtr = mem.Allocate(0x20020000L, 4 * 8);
            mem.PutInt64(new IntPtr(ModBase + DbRva + PersonTblOff), personTablePtr.ToInt64());
            mem.PutInt64(personTablePtr, ModBase + PersonTblVtRva);
            mem.PutInt64(new IntPtr(personTablePtr.ToInt64() + VecOff), vecPtr.ToInt64());
            mem.PutInt64(vecPtr, arrPtr.ToInt64());
            mem.PutInt64(new IntPtr(vecPtr.ToInt64() + 8), arrPtr.ToInt64() + 4 * 8);

            var apCol = mem.Allocate(0x21000000L, 32);
            var apVtMeta = mem.Allocate(0x21001000L, 32);
            mem.PutInt32(apCol, 1);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 4), 0x288);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 12), (int)ActualPlayerTdRva);
            mem.PutInt64(apVtMeta, apCol.ToInt64());

            var full = mem.Allocate(0x30000000L, 0x320);
            var per = new IntPtr(full.ToInt64() + 0x288);
            mem.PutInt64(per, apVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(per.ToInt64() + 0x08), 1);
            mem.PutInt32(new IntPtr(per.ToInt64() + 0x0C), 888001);
            mem.PutInt64(new IntPtr(full.ToInt64() + 0x148), ModBase + PlayingDataVtRva);
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x278), 0x80);
            for (int a = 15; a < 69; a++)
                mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + a), 60);
            mem.PutByteRaw(new IntPtr(full.ToInt64() + 0x150 + 17), 75); // Finishing = 15
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x264), 160);    // CA = 160
            mem.PutInt16Raw(new IntPtr(full.ToInt64() + 0x266), 185);    // PA = 185
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 8), per.ToInt64());

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(ModBase), new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)ModBase,
                DatabaseInstanceRva = DbRva,
                PersonTableOffset = PersonTblOff,
                PersonTableVecOffset = VecOff,
                PersonDbTableVtableRva = PersonTblVtRva,
                PlayingDataVtableRva = PlayingDataVtRva,
                ActualPlayerTypeDescRva = ActualPlayerTdRva
            });

            var pSession = new EntitySession(1, "p_888001_db_1", null)
            {
                Category = EntityCategory.Person,
                Uid = 888001,
                DbIndex = 1
            };
            var finishingField = new FieldRecord
            {
                Id = "f_fin",
                SectionGroup = "PlayerAttributeSections",
                PathLabel = "Kỹ thuật",
                Name = "Dứt điểm",
                Kind = "number",
                Value = "15",
                OwnerSession = pSession
            };
            var caField = new FieldRecord
            {
                Id = "f_ca",
                SectionGroup = "PlayerAttributeSections",
                PathLabel = "Chỉ số > Chỉ số chính > Năng lực",
                Name = "Năng lực hiện tại",
                Kind = "number",
                Value = "160",
                OwnerSession = pSession
            };
            var paField = new FieldRecord
            {
                Id = "f_pa",
                SectionGroup = "PlayerAttributeSections",
                PathLabel = "Chỉ số > Chỉ số chính > Năng lực",
                Name = "Tiềm năng",
                Kind = "number",
                Value = "185",
                OwnerSession = pSession
            };
            pSession.SnapshotFields = new[] { finishingField, caField, paField };

            engine.RamWritesDisabled = true;
            Check(engine.BuildStatusFragmentJson().Contains("\"ramWritesDisabled\":true"), "Status JSON emits ramWritesDisabled=true");
            mem.ResetWriteCount();

            // Write via TryWriteField must short-circuit with ram_writes_disabled and 0 writes
            Check(!engine.TryWriteField(finishingField, "20", out var outcome), "TryWriteField blocked when RamWritesDisabled=true");
            Equal("ram_writes_disabled", outcome.FallbackReason, "TryWriteField FallbackReason == ram_writes_disabled");
            Equal(0, mem.WriteOps, "0 bytes written when RamWritesDisabled=true");
            Check(!engine.IsFieldQuarantined("finishing"), "Kill-switch NEVER triggers field quarantine");

            // Mixed batch: set falls back cleanly, read STILL succeeds at full RAM speed!
            var mixedBatch = engine.ExecuteDirectBatch(new[]
            {
                new RamDirectBatchRequestItem { Key = "w1", RefKey = "p_888001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Kỹ thuật", Name = "Dứt điểm", Value = "20", Mode = "set" },
                new RamDirectBatchRequestItem { Key = "r1", RefKey = "p_888001_db_1", SectionGroup = "PlayerAttributeSections", Path = "Kỹ thuật", Name = "Dứt điểm", Mode = "read" }
            });
            Check(mixedBatch.Results[0].FallbackNeeded && mixedBatch.Results[0].Error == "ram_writes_disabled", "Batch set item falls back with ram_writes_disabled");
            Check(mixedBatch.Results[1].Ok && mixedBatch.Results[1].Value == "15", "Batch read item STILL reads RAM at full speed when RamWritesDisabled=true");
            Equal(0, mem.WriteOps, "Still 0 RAM write ops across batch");

            // Bulk tactics reader STILL works at full speed when RamWritesDisabled=true
            Check(engine.TryReadPlayerTacticsRam(1, 888001, out var snap) && snap != null && snap.Ca == 160 && snap.Attrs["finishing"] == 15, "Tactics RAM read works while RamWritesDisabled=true");

            // Re-enable RAM writes -> write succeeds again!
            engine.RamWritesDisabled = false;
            Check(engine.TryWriteField(finishingField, "20", out var okOutcome) && okOutcome.Written, "TryWriteField succeeds after disabling kill-switch");
            Equal(1, mem.WriteOps, "Exactly 1 write op performed after re-enabling");
        }

        private static void TestV632StaffAndOppositionRamReaders()
        {
            // 1. OppositionPlayerLiteMetaProps is a strict 12-prop subset of OppositionPlayerProps
            Equal(12, OppositionHelper.OppositionPlayerLiteMetaProps.Length, "OppositionPlayerLiteMetaProps has 12 metadata props");
            var fullOppSet = new HashSet<string>(OppositionHelper.OppositionPlayerProps, StringComparer.Ordinal);
            for (int i = 0; i < OppositionHelper.OppositionPlayerLiteMetaProps.Length; i++)
                Check(fullOppSet.Contains(OppositionHelper.OppositionPlayerLiteMetaProps[i]), $"Lite prop {OppositionHelper.OppositionPlayerLiteMetaProps[i]} exists in OppositionPlayerProps");

            // 2. Build synthetic RAM with 3 persons:
            //    dbIdx=1: ActualPlayer (opposition striker)
            //    dbIdx=2: ActualNonPlayer (scaled 5-star coach)
            //    dbIdx=3: HumanNonPlayer (unscaled manager with a zeroed coaching byte)
            var mem = new SyntheticRamAccessor();
            const long ModBase = 0x180000000L;
            const uint DbRva = 0x10000U;
            const int PersonTblOff = 0x68;
            const int VecOff = 0x80;
            const uint PersonTblVtRva = 0x2000U;
            const uint PlayingDataVtRva = 0x3000U;
            const uint ActualPlayerTdRva = 0x4000U;
            const uint ActualNonPlayerTdRva = 0x4100U;
            const uint HumanNonPlayerTdRva = 0x4200U;
            const uint PlayerAndNonPlayerTdRva = 0x4300U;

            mem.Allocate(ModBase, 0x20000);
            var personTablePtr = mem.Allocate(0x20000000L, 0x100);
            var vecPtr = mem.Allocate(0x20010000L, 0x20);
            var arrPtr = mem.Allocate(0x20020000L, 6 * 8);
            mem.PutInt64(new IntPtr(ModBase + DbRva + PersonTblOff), personTablePtr.ToInt64());
            mem.PutInt64(personTablePtr, ModBase + PersonTblVtRva);
            mem.PutInt64(new IntPtr(personTablePtr.ToInt64() + VecOff), vecPtr.ToInt64());
            mem.PutInt64(vecPtr, arrPtr.ToInt64());
            mem.PutInt64(new IntPtr(vecPtr.ToInt64() + 8), arrPtr.ToInt64() + 6 * 8);

            // RTTI metadata for ActualPlayer (subObjOffset = 0x288)
            var apCol = mem.Allocate(0x21000000L, 32);
            var apVtMeta = mem.Allocate(0x21001000L, 32);
            mem.PutInt32(apCol, 1);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 4), 0x288);
            mem.PutInt32(new IntPtr(apCol.ToInt64() + 12), (int)ActualPlayerTdRva);
            mem.PutInt64(apVtMeta, apCol.ToInt64());

            // RTTI metadata for ActualNonPlayer (subObjOffset = 0xF8)
            var npCol = mem.Allocate(0x21010000L, 32);
            var npVtMeta = mem.Allocate(0x21011000L, 32);
            mem.PutInt32(npCol, 1);
            mem.PutInt32(new IntPtr(npCol.ToInt64() + 4), 0xF8);
            mem.PutInt32(new IntPtr(npCol.ToInt64() + 12), (int)ActualNonPlayerTdRva);
            mem.PutInt64(npVtMeta, npCol.ToInt64());

            // RTTI metadata for HumanNonPlayer (subObjOffset = 0xF8)
            var hmCol = mem.Allocate(0x21020000L, 32);
            var hmVtMeta = mem.Allocate(0x21021000L, 32);
            mem.PutInt32(hmCol, 1);
            mem.PutInt32(new IntPtr(hmCol.ToInt64() + 4), 0xF8);
            mem.PutInt32(new IntPtr(hmCol.ToInt64() + 12), (int)HumanNonPlayerTdRva);
            mem.PutInt64(hmVtMeta, hmCol.ToInt64());

            // dbIdx=1: Opposition ActualPlayer (uid=910001)
            var oppFull = mem.Allocate(0x30000000L, 0x320);
            var oppPer = new IntPtr(oppFull.ToInt64() + 0x288);
            mem.PutInt64(oppPer, apVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(oppPer.ToInt64() + 0x08), 1);
            mem.PutInt32(new IntPtr(oppPer.ToInt64() + 0x0C), 910001);
            mem.PutInt64(new IntPtr(oppFull.ToInt64() + 0x148), ModBase + PlayingDataVtRva);
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x278), 0x80); // scaled player
            mem.PutInt16Raw(new IntPtr(oppFull.ToInt64() + 0x258), 9200); // Sharpness
            mem.PutInt16Raw(new IntPtr(oppFull.ToInt64() + 0x25A), -210); // Fatigue
            mem.PutInt16Raw(new IntPtr(oppFull.ToInt64() + 0x25C), 8950); // Condition
            mem.PutInt16Raw(new IntPtr(oppFull.ToInt64() + 0x264), 168);  // CA
            mem.PutInt16Raw(new IntPtr(oppFull.ToInt64() + 0x266), 179);  // PA
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x26C), 14);    // Morale
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 67), 16 * 5); // Composure = 16
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 58), 11 * 5); // Bravery = 11
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 68), 9 * 5);  // Concentration = 9
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 32), 15 * 5); // Anticipation = 15
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 53), 18 * 5); // Pace = 18
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 49), 17 * 5); // Acceleration = 17
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 17), 19 * 5); // Finishing = 19
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 62), 7 * 5);  // ImportantMatches = 7
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 59), 13 * 5); // Consistency = 13
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 56), 17 * 5); // Dirtiness = 17
            mem.PutByteRaw(new IntPtr(oppFull.ToInt64() + 0x150 + 63), 15 * 5); // InjuryProneness = 15
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 1 * 8), oppPer.ToInt64());

            // dbIdx=2: Scaled ActualNonPlayer Coach (uid=920002)
            var coachFull = mem.Allocate(0x31000000L, 0x200);
            var coachPer = new IntPtr(coachFull.ToInt64() + 0xF8);
            mem.PutInt64(coachPer, npVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(coachPer.ToInt64() + 0x08), 2);
            mem.PutInt32(new IntPtr(coachPer.ToInt64() + 0x0C), 920002);
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0xEB), 0x01); // NonPlayerScaled = true
            mem.PutInt16Raw(new IntPtr(coachFull.ToInt64() + 0xD8), 7850); // WorldRep
            mem.PutInt16Raw(new IntPtr(coachFull.ToInt64() + 0xDA), 175);  // CA
            mem.PutInt16Raw(new IntPtr(coachFull.ToInt64() + 0xDC), 188);  // PA
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x32), 19 * 5); // Attacking = 19
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x33), 14 * 5); // Defending = 14
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x34), 16 * 5); // Fitness = 16
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x2B), 12 * 5); // Goalkeeping = 12
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x37), 18 * 5); // Tactical = 18
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x36), 20 * 5); // Technical = 20
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x35), 17 * 5); // Possession = 17
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x43), 15 * 5); // SetPieces = 15
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x1D), 20 * 5); // Determination = 20
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x14), 18);     // Discipline (direct) = 18
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x2F), 19 * 5); // Motivating = 19
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x2E), 16 * 5); // PeopleMgmt = 16
            mem.PutByteRaw(new IntPtr(coachFull.ToInt64() + 0x1C), 17);     // Youngsters (direct) = 17
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 2 * 8), coachPer.ToInt64());

            // dbIdx=3: Unscaled HumanNonPlayer Manager (uid=930003)
            var mgrFull = mem.Allocate(0x32000000L, 0x200);
            var mgrPer = new IntPtr(mgrFull.ToInt64() + 0xF8);
            mem.PutInt64(mgrPer, hmVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(mgrPer.ToInt64() + 0x08), 3);
            mem.PutInt32(new IntPtr(mgrPer.ToInt64() + 0x0C), 930003);
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0xEB), 0x00); // NonPlayerScaled = false
            mem.PutInt16Raw(new IntPtr(mgrFull.ToInt64() + 0xD8), 6400);
            mem.PutInt16Raw(new IntPtr(mgrFull.ToInt64() + 0xDA), 140);
            mem.PutInt16Raw(new IntPtr(mgrFull.ToInt64() + 0xDC), 190);
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x32), 15); // Attacking = 15 (unscaled)
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x2B), 0);  // Goalkeeping = 0 (unset stays 0)
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x14), 19); // Discipline = 19
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x1C), 14); // Youngsters = 14
            mem.PutInt64(new IntPtr(arrPtr.ToInt64() + 3 * 8), mgrPer.ToInt64());

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(ModBase), new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)ModBase,
                DatabaseInstanceRva = DbRva,
                PersonTableOffset = PersonTblOff,
                PersonTableVecOffset = VecOff,
                PersonDbTableVtableRva = PersonTblVtRva,
                PlayingDataVtableRva = PlayingDataVtRva,
                ActualPlayerTypeDescRva = ActualPlayerTdRva,
                ActualNonPlayerTypeDescRva = ActualNonPlayerTdRva,
                HumanNonPlayerTypeDescRva = HumanNonPlayerTdRva,
                PlayerAndNonPlayerTypeDescRva = PlayerAndNonPlayerTdRva
            });

            // Even with RamWritesDisabled=true, read-only Staff & Opposition RAM readers run at full speed!
            engine.RamWritesDisabled = true;

            // 3. Opposition Player RAM Reader (both direct dbIdx and uid-only lookup)
            Check(engine.TryReadOppositionPlayerRam(-1, 910001, out var oppSnap) && oppSnap != null, "TryReadOppositionPlayerRam succeeds via uid-only lookup");
            Equal(168, oppSnap.Ca, "Opposition RAM CA");
            Equal(179, oppSnap.Pa, "Opposition RAM PA");
            Equal(8950, oppSnap.Condition, "Opposition RAM Condition");
            Equal(9200, oppSnap.Sharpness, "Opposition RAM Sharpness");
            Equal(-210, oppSnap.Fatigue, "Opposition RAM Fatigue");
            Equal(14, oppSnap.Morale, "Opposition RAM Morale");
            Equal(16, oppSnap.Composure, "Opposition RAM Composure");
            Equal(11, oppSnap.Bravery, "Opposition RAM Bravery");
            Equal(9, oppSnap.Concentration, "Opposition RAM Concentration");
            Equal(15, oppSnap.Anticipation, "Opposition RAM Anticipation");
            Equal(18, oppSnap.Pace, "Opposition RAM Pace");
            Equal(17, oppSnap.Acceleration, "Opposition RAM Acceleration");
            Equal(19, oppSnap.Finishing, "Opposition RAM Finishing");
            Equal(7, oppSnap.ImportantMatches, "Opposition RAM ImportantMatches");
            Equal(13, oppSnap.Consistency, "Opposition RAM Consistency");
            Equal(17, oppSnap.Dirtiness, "Opposition RAM Dirtiness");
            Equal(15, oppSnap.InjuryProneness, "Opposition RAM InjuryProneness");
            Check(!engine.TryReadOppositionPlayerRam(2, 920002, out _), "TryReadOppositionPlayerRam rejects ActualNonPlayer");

            // 4. Staff Coaching RAM Reader (scaled ActualNonPlayer + unscaled HumanNonPlayer)
            Check(engine.TryReadStaffCoachingRam(2, 920002, out var staffSnap) && staffSnap != null, "TryReadStaffCoachingRam succeeds for scaled ActualNonPlayer");
            Equal(175, staffSnap.Ca, "Staff RAM CA");
            Equal(188, staffSnap.Pa, "Staff RAM PA");
            Equal(7850, staffSnap.WorldReputation, "Staff RAM WorldReputation");
            Equal(19, staffSnap.Attacking, "Staff RAM Attacking");
            Equal(14, staffSnap.Defending, "Staff RAM Defending");
            Equal(16, staffSnap.Fitness, "Staff RAM Fitness");
            Equal(12, staffSnap.Goalkeeping, "Staff RAM Goalkeeping");
            Equal(18, staffSnap.Tactical, "Staff RAM Tactical");
            Equal(20, staffSnap.Technical, "Staff RAM Technical");
            Equal(17, staffSnap.Possession, "Staff RAM Possession");
            Equal(15, staffSnap.SetPieces, "Staff RAM SetPieces");
            Equal(20, staffSnap.Determination, "Staff RAM Determination");
            Equal(18, staffSnap.Discipline, "Staff RAM Discipline (direct)");
            Equal(19, staffSnap.Motivating, "Staff RAM Motivating");
            Equal(16, staffSnap.PeopleManagement, "Staff RAM PeopleManagement");
            Equal(17, staffSnap.WorkingWithYoungsters, "Staff RAM WorkingWithYoungsters (direct)");

            Check(engine.TryReadStaffCoachingRam(-1, 930003, out var mgrSnap) && mgrSnap != null, "TryReadStaffCoachingRam succeeds for unscaled HumanNonPlayer via uid-only lookup");
            Equal(140, mgrSnap.Ca, "Human Manager RAM CA");
            Equal(190, mgrSnap.Pa, "Human Manager RAM PA");
            Equal(6400, mgrSnap.WorldReputation, "Human Manager RAM WorldRep");
            Equal(15, mgrSnap.Attacking, "Human Manager RAM Attacking (unscaled)");
            Equal(0, mgrSnap.Goalkeeping, "Human Manager RAM raw 0 stays 0");
            Equal(19, mgrSnap.Discipline, "Human Manager RAM Discipline");
            Equal(14, mgrSnap.WorkingWithYoungsters, "Human Manager RAM Youngsters");

            Check(!engine.TryReadStaffCoachingRam(1, 910001, out _), "TryReadStaffCoachingRam rejects ActualPlayer (clean Native fallback)");

            // 5. Human Manager locked-zero specialist fields in BOTH 'Sections' (sections=details) & 'StaffDetailsSections':
            //    TryWriteField MUST short-circuit with human_manager_locked_zero, write 0 bytes, and NEVER quarantine!
            engine.RamWritesDisabled = false;
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x31), 15); // Tactical Knowledge raw=15 while IGE reports 0
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x30), 15); // Physiotherapy raw=15 while IGE reports 0
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x3F), 15); // Sports Science raw=15 while IGE reports 0
            mem.PutByteRaw(new IntPtr(mgrFull.ToInt64() + 0x41), 15); // Negotiating raw=15 while IGE reports 0

            var hmSession = new EntitySession(99, "p_930003_db_3", null) { Category = EntityCategory.Person, Uid = 930003, DbIndex = 3 };
            var fHmCa = new FieldRecord { OwnerSession = hmSession, SectionGroup = "Sections", PathLabel = "Năng lực", Name = "Năng lực hiện tại", Kind = "number", Value = "140" };
            var fHmPa = new FieldRecord { OwnerSession = hmSession, SectionGroup = "Sections", PathLabel = "Năng lực", Name = "Tiềm năng", Kind = "number", Value = "190" };
            var fHmTac = new FieldRecord { OwnerSession = hmSession, SectionGroup = "Sections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Kiến thức", Name = "Kiến thức chiến thuật", Kind = "number", Value = "0" };
            var fHmPhy = new FieldRecord { OwnerSession = hmSession, SectionGroup = "Sections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Y tế", Name = "Vật lý trị liệu", Kind = "number", Value = "0" };
            var fHmSci = new FieldRecord { OwnerSession = hmSession, SectionGroup = "Sections", PathLabel = "Sections", Name = "Khoa học thể thao", Kind = "number", Value = "0" };
            var fHmNeg = new FieldRecord { OwnerSession = hmSession, SectionGroup = "Sections", PathLabel = "Chỉ số > Chỉ số chính > Chỉ số chính > Kiến thức", Name = "Đàm phán", Kind = "number", Value = "0" };
            hmSession.SnapshotFields = new[] { fHmCa, fHmPa, fHmTac, fHmPhy, fHmSci, fHmNeg };

            mem.ResetWriteCount();
            for (int attempt = 0; attempt < 3; attempt++)
            {
                Check(!engine.TryWriteField(fHmTac, "20", out var oTac) && oTac.FallbackReason == "human_manager_locked_zero", $"HumanMgr TacticalKnowledge blocked (attempt {attempt + 1})");
                Check(!engine.TryWriteField(fHmPhy, "20", out var oPhy) && oPhy.FallbackReason == "human_manager_locked_zero", $"HumanMgr Physiotherapy blocked (attempt {attempt + 1})");
                Check(!engine.TryWriteField(fHmSci, "20", out var oSci) && oSci.FallbackReason == "human_manager_locked_zero", $"HumanMgr SportsScience blocked (attempt {attempt + 1})");
                Check(!engine.TryWriteField(fHmNeg, "20", out var oNeg) && oNeg.FallbackReason == "human_manager_locked_zero", $"HumanMgr Negotiating blocked (attempt {attempt + 1})");
            }
            Equal(0, mem.WriteOps, "0 RAM bytes written on Human Manager locked-zero fields");
            Check(!engine.IsFieldQuarantined("staff_tactical_knowledge"), "TacticalKnowledge NEVER falsely quarantined");
            Check(!engine.IsFieldQuarantined("staff_physiotherapy"), "Physiotherapy NEVER falsely quarantined");
            Check(!engine.IsFieldQuarantined("staff_sports_science"), "SportsScience NEVER falsely quarantined");
            Check(!engine.IsFieldQuarantined("staff_negotiating"), "Negotiating NEVER falsely quarantined");
        }

        private static void TestV633NativeReadGateAndBoundedWindow()
        {
            // 1. Route classification: Native Bindable reads are gated; RAM-only & mutating routes are NOT gated
            Check(BridgeController.IsNativeReadEndpointPath("/api/staff"), "/api/staff is Native read gated");
            Check(BridgeController.IsNativeReadEndpointPath("/api/opposition"), "/api/opposition is Native read gated");
            Check(BridgeController.IsNativeReadEndpointPath("/api/squad"), "/api/squad is Native read gated");
            Check(BridgeController.IsNativeReadEndpointPath("/api/scout"), "/api/scout is Native read gated");
            Check(BridgeController.IsNativeReadEndpointPath("/api/entity"), "/api/entity is Native read gated");
            Check(!BridgeController.IsNativeReadEndpointPath("/api/ram/batch"), "/api/ram/batch bypasses Native read gate");
            Check(!BridgeController.IsNativeReadEndpointPath("/api/ram/diag"), "/api/ram/diag bypasses Native read gate");
            Check(!BridgeController.IsNativeReadEndpointPath("/api/safety"), "/api/safety bypasses Native read gate");
            Check(!BridgeController.IsNativeReadEndpointPath("/api/field/set"), "/api/field/set bypasses Native read gate");

            // 2. Strict single-flight FIFO, cancel drop, queue cap, idempotent double-release, exception recovery & watchdog
            var deferredDispatches = new Queue<Action>();
            var pendingWatchdogs = new List<(Action fire, bool cancelled)>();
            var gate = new NativeReadConcurrencyGate(
                maxQueued: 3,
                watchdogMs: 5000,
                dispatchNext: act => deferredDispatches.Enqueue(act),
                scheduleWatchdog: (_, cb) =>
                {
                    int idx = pendingWatchdogs.Count;
                    pendingWatchdogs.Add((cb, false));
                    return () =>
                    {
                        var entry = pendingWatchdogs[idx];
                        pendingWatchdogs[idx] = (entry.fire, true);
                    };
                });

            var order = new List<string>();
            Action activeRelease = null;
            int activeNow = 0;
            int maxActive = 0;

            Action<string, Func<bool>, Action<string>> submit = (label, isCan, onAb) =>
            {
                gate.Enqueue(
                    isCan,
                    rel =>
                    {
                        activeNow++;
                        if (activeNow > maxActive) maxActive = activeNow;
                        order.Add("start:" + label);
                        activeRelease = () =>
                        {
                            activeNow--;
                            rel();
                        };
                    },
                    onAb);
            };

            bool cancelled2 = false;
            string aborted2 = null;
            string aborted5 = null;

            // Item 1 starts immediately
            submit("r1", () => false, null);
            Check(gate.IsBusy && gate.QueuedCount == 0, "r1 active, queue empty");
            Equal(1, maxActive, "maxActive == 1 after r1");

            // Items 2, 3, 4 fill queue (maxQueued = 3)
            submit("r2", () => cancelled2, s => aborted2 = s);
            submit("r3", () => false, null);
            submit("r4", () => false, null);
            Equal(3, gate.QueuedCount, "3 items queued behind r1");

            // Item 5 exceeds maxQueued -> rejected with bridge_busy immediately!
            submit("r5", () => false, s => aborted5 = s);
            Check(aborted5 != null && aborted5.Contains("bridge_busy"), "5th item rejected with bridge_busy");
            Equal(1L, gate.RejectedBusy, "RejectedBusy == 1");

            // Cancel r2 while queued -> must be skipped in 0ms without starting when r1 finishes!
            cancelled2 = true;
            var r1Rel = activeRelease;
            r1Rel();
            // Idempotent double-release must NOT dispatch a second concurrent item!
            r1Rel();
            Check(aborted2 != null && aborted2.Contains("cancelled"), "Cancelled r2 aborted without starting");
            Equal(1L, gate.DroppedCancelled, "DroppedCancelled == 1");
            Equal(1, deferredDispatches.Count, "Exactly 1 next item (r3) dispatched to next frame despite double-release");

            // Run r3 -> finishes cleanly -> dispatches r4
            deferredDispatches.Dequeue()();
            Equal("start:r3", order[order.Count - 1], "r3 started next in FIFO order");
            activeRelease();
            Equal(1, deferredDispatches.Count, "r4 dispatched after r3");

            // Run r4 -> simulate stalled handler released by watchdog!
            deferredDispatches.Dequeue()();
            Equal("start:r4", order[order.Count - 1], "r4 started");
            var lastWd = pendingWatchdogs[pendingWatchdogs.Count - 1];
            Check(!lastWd.cancelled, "r4 watchdog is active");
            lastWd.fire();
            Equal(1L, gate.WatchdogReleases, "Watchdog released stalled r4");
            Check(!gate.IsBusy && gate.QueuedCount == 0, "Gate idle after r4 watchdog release");
            Equal(1, maxActive, "Concurrency NEVER exceeded 1 across entire lifecycle");

            // Exception inside handler must NOT jam the gate
            string exResp = null;
            gate.Enqueue(() => false, _ => throw new InvalidOperationException("boom"), s => exResp = s);
            Check(exResp != null && exResp.Contains("boom"), "Exception reported via onAborted");
            Check(!gate.IsBusy, "Gate released cleanly after handler exception");

            // 3. BoundedAsyncWindow: 120 items with window=12 -> peak concurrency strictly <= 12 & all 120 finish!
            int winActive = 0;
            int winPeak = 0;
            int winDoneCount = 0;
            bool allFinished = false;
            var pendingDoneCbs = new Queue<Action>();

            BoundedAsyncWindow.Run(
                120,
                12,
                (idx, done) =>
                {
                    winActive++;
                    if (winActive > winPeak) winPeak = winActive;
                    pendingDoneCbs.Enqueue(() =>
                    {
                        winActive--;
                        winDoneCount++;
                        done();
                    });
                },
                () => allFinished = true);

            Equal(12, winPeak, "BoundedAsyncWindow starts exactly 12 items initially");
            Equal(12, pendingDoneCbs.Count, "12 callbacks pending");
            Check(!allFinished, "Not finished while items pending");

            while (pendingDoneCbs.Count > 0)
                pendingDoneCbs.Dequeue()();

            Equal(12, winPeak, "BoundedAsyncWindow peak concurrency NEVER exceeded 12 across 120 items");
            Equal(120, winDoneCount, "All 120 items completed");
            Check(allFinished, "onAllDone fired once all 120 completed");

            // Synchronous completion inside startItem (stack-overflow safety check across 500 items!)
            int syncCount = 0;
            bool syncAllDone = false;
            BoundedAsyncWindow.Run(500, 12, (idx, done) => { syncCount++; done(); }, () => syncAllDone = true);
            Equal(500, syncCount, "BoundedAsyncWindow iterative pump handles 500 sync completions without stack overflow");
            Check(syncAllDone, "Sync onAllDone fired");

            // 4. TransientBindSlotPool: global cap <= 16 across 150 simultaneous BindObjPropsWithContext calls!
            var poolDeferred = new Queue<Action>();
            var poolReleases = new Queue<Action>();
            var bindPool = new TransientBindSlotPool(16, act => poolDeferred.Enqueue(act));
            int poolStarted = 0;
            for (int i = 0; i < 150; i++)
            {
                bindPool.AcquireAndRun(rel =>
                {
                    poolStarted++;
                    poolReleases.Enqueue(rel);
                });
            }
            Equal(16, poolStarted, "TransientBindSlotPool starts exactly 16 roots initially out of 150");
            Equal(16, bindPool.ActiveCount, "TransientBindSlotPool active == 16");
            Equal(16, bindPool.PeakActive, "TransientBindSlotPool peak == 16");
            Equal(134, bindPool.QueuedCount, "TransientBindSlotPool queued == 134");
            Equal(134L, bindPool.TotalThrottled, "TransientBindSlotPool throttled == 134");

            // Drain all 150 slots, verifying peak NEVER exceeds 16 even with double-release!
            while (poolReleases.Count > 0 || poolDeferred.Count > 0)
            {
                while (poolReleases.Count > 0)
                {
                    var rel = poolReleases.Dequeue();
                    rel();
                    rel(); // idempotent double-release
                }
                while (poolDeferred.Count > 0)
                    poolDeferred.Dequeue()();
            }
            Equal(150, poolStarted, "All 150 transient binds completed");
            Equal(16, bindPool.PeakActive, "Global transient bind peak NEVER exceeded 16");
            Equal(0, bindPool.ActiveCount, "TransientBindSlotPool active == 0 after drain");
            Equal(0, bindPool.QueuedCount, "TransientBindSlotPool queued == 0 after drain");
        }

        private static void TestHttpBindRetryCoordinator()
        {
            // 1. Delay schedule & log rate-limiting
            Equal(2000, HttpBindRetryCoordinator.ComputeRetryDelayMs(1), "First failure retries in 2000ms");
            Equal(3000, HttpBindRetryCoordinator.ComputeRetryDelayMs(2), "Attempt 2 retries in 3000ms");
            Equal(3000, HttpBindRetryCoordinator.ComputeRetryDelayMs(5), "Attempt 5 retries in 3000ms");
            Equal(5000, HttpBindRetryCoordinator.ComputeRetryDelayMs(6), "Attempt 6+ retries in 5000ms");
            Check(HttpBindRetryCoordinator.ShouldLogFailure(1), "Logs attempt 1");
            Check(!HttpBindRetryCoordinator.ShouldLogFailure(2), "Suppresses spam on attempt 2");
            Check(!HttpBindRetryCoordinator.ShouldLogFailure(4), "Suppresses spam on attempt 4");
            Check(HttpBindRetryCoordinator.ShouldLogFailure(5), "Logs attempt 5");
            Check(HttpBindRetryCoordinator.ShouldLogFailure(10), "Logs attempt 10");
            Check(!HttpBindRetryCoordinator.ShouldLogFailure(15), "Suppresses spam on attempt 15");
            Check(HttpBindRetryCoordinator.ShouldLogFailure(20), "Logs attempt 20");

            // 2. Immediate bind success on attempt 1
            var logs1 = new List<string>();
            int scheduled1 = 0;
            var okCoord = new HttpBindRetryCoordinator(
                () => null,
                (ms, cb) => { scheduled1++; return () => { }; },
                msg => logs1.Add(msg));
            Check(okCoord.TryStartOrScheduleRetry(), "Immediate bind returns true");
            Check(okCoord.IsStarted, "IsStarted == true on immediate bind");
            Equal(1, okCoord.AttemptCount, "AttemptCount == 1");
            Equal(0, scheduled1, "No retry scheduled when attempt 1 succeeds");
            Equal(1, logs1.Count, "Single listening log emitted");
            Check(logs1[0].Contains("HTTP API listening"), "Listening log mentions HTTP API");

            // 3. Transient port 27027 conflict (error 183) -> recovers on attempt 4!
            var logs2 = new List<string>();
            var delays2 = new List<int>();
            Action nextRetry = null;
            int callNo = 0;
            var retryCoord = new HttpBindRetryCoordinator(
                () =>
                {
                    callNo++;
                    if (callNo == 1) return "HttpListenerException: prefix conflict (183)";
                    if (callNo == 2) throw new InvalidOperationException("still busy");
                    if (callNo == 3) return "still busy 3";
                    return null; // Port freed!
                },
                (ms, cb) =>
                {
                    delays2.Add(ms);
                    nextRetry = cb;
                    return () => { nextRetry = null; };
                },
                msg => logs2.Add(msg));

            Check(!retryCoord.TryStartOrScheduleRetry(), "Attempt 1 fails cleanly");
            Check(!retryCoord.IsStarted, "Not started after attempt 1");
            Equal(1, delays2.Count, "1 retry scheduled");
            Equal(2000, delays2[0], "First retry delay is 2000ms");
            Equal(1, logs2.Count, "Attempt 1 failure logged once");

            // Attempt 2 (throws exception) -> caught and rescheduled cleanly, no log spam
            nextRetry();
            Check(!retryCoord.IsStarted, "Not started after attempt 2");
            Equal(3000, delays2[1], "Second retry delay is 3000ms");
            Equal(1, logs2.Count, "Attempt 2 did not spam log");

            // Attempt 3 -> fails cleanly, rescheduled, no log spam
            nextRetry();
            Check(!retryCoord.IsStarted, "Not started after attempt 3");
            Equal(3000, delays2[2], "Third retry delay is 3000ms");
            Equal(1, logs2.Count, "Attempt 3 did not spam log");

            // Attempt 4 -> port freed, recovers!
            nextRetry();
            Check(retryCoord.IsStarted, "Recovered on attempt 4");
            Equal(4, retryCoord.AttemptCount, "AttemptCount == 4");
            Equal(2, logs2.Count, "Recovery logged once");
            Check(logs2[1].Contains("Recovered"), "Recovery log mentions Recovered");

            // Extra call after started is a no-op
            Check(retryCoord.TryStartOrScheduleRetry(), "Subsequent call returns true immediately");
            Equal(4, retryCoord.AttemptCount, "No extra bind attempt after started");

            // 4. Stop() cancels pending retry and prevents stale callback execution
            bool cancelInvoked = false;
            Action staleCb = null;
            int stopAttempts = 0;
            var stopCoord = new HttpBindRetryCoordinator(
                () => { stopAttempts++; return "busy"; },
                (ms, cb) =>
                {
                    staleCb = cb;
                    return () => { cancelInvoked = true; };
                });
            Check(!stopCoord.TryStartOrScheduleRetry(), "Initial attempt fails");
            Equal(1, stopAttempts, "1 attempt made before Stop");
            stopCoord.Stop();
            Check(stopCoord.IsStopped, "IsStopped == true after Stop");
            Check(cancelInvoked, "Stop invoked pending timer cancellation");
            staleCb();
            Equal(1, stopAttempts, "Stale callback after Stop did NOT trigger another bind attempt");
        }

        private static void TestSearchBucketQuotaHelper()
        {
            // 1. Yamal scenario: 60 people + 60 fuzzy clubs, limit=60 -> PersonList gets majority, Clubs still included
            var yamal = SearchBucketQuotaHelper.AllocateCounts(new[] { 60, 60, 0, 0, 0 }, 60);
            Equal(5, yamal.Length, "Yamal allocation length == 5");
            Equal(45, yamal[0], "Yamal PersonList gets 30 reserved + 15 overflow = 45");
            Equal(15, yamal[1], "Yamal Clubs gets 15 reserved");
            Equal(0, yamal[2], "Yamal Competitions == 0");
            Equal(60, yamal.Sum(), "Yamal total == 60");

            // 2. All 5 buckets full with limit=60 -> balanced weighted distribution (31 + 15 + 6 + 4 + 4 = 60)
            var full = SearchBucketQuotaHelper.AllocateCounts(new[] { 100, 100, 100, 100, 100 }, 60);
            Equal(31, full[0], "Full PersonList == 31");
            Equal(15, full[1], "Full Clubs == 15");
            Equal(6, full[2], "Full Competitions == 6");
            Equal(4, full[3], "Full Nations == 4");
            Equal(4, full[4], "Full NationalTeams == 4");
            Equal(60, full.Sum(), "Full total == 60");

            // 3. Few people (e.g. Haaland = 3), many clubs (60) -> unused person slots flow into clubs cleanly
            var haaland = SearchBucketQuotaHelper.AllocateCounts(new[] { 3, 60, 0, 0, 0 }, 60);
            Equal(3, haaland[0], "Haaland takes all 3 people");
            Equal(57, haaland[1], "Haaland fills remaining 57 with clubs");
            Equal(60, haaland.Sum(), "Haaland total == 60");

            // 4. Tiny limit (limit=3) with all buckets non-empty -> PersonList, Clubs, Competitions each get >=1
            var tiny = SearchBucketQuotaHelper.AllocateCounts(new[] { 10, 10, 10, 10, 10 }, 3);
            Equal(1, tiny[0], "Tiny limit gives PersonList 1");
            Equal(1, tiny[1], "Tiny limit gives Clubs 1");
            Equal(1, tiny[2], "Tiny limit gives Competitions 1");
            Equal(3, tiny.Sum(), "Tiny total == 3");

            // 5. Edge cases: empty / zero limit / negative counts
            Equal(0, SearchBucketQuotaHelper.AllocateCounts(Array.Empty<int>(), 60).Length, "Empty buckets -> empty array");
            Equal(0, SearchBucketQuotaHelper.AllocateCounts(new[] { 10, 10 }, 0).Sum(), "Zero limit -> sum 0");
            var neg = SearchBucketQuotaHelper.AllocateCounts(new[] { -5, 4 }, 10);
            Equal(0, neg[0], "Negative available clamped to 0");
            Equal(4, neg[1], "Positive bucket unaffected by negative sibling");
        }

        private static void TestGenderFlagHelper()
        {
            // Person: IsPersonFemale is authoritative
            Check(GenderFlagHelper.IsFemaleValue(true, false, false, 0, "male", true), "Person IsPersonFemale=true -> female");
            Check(!GenderFlagHelper.IsFemaleValue(false, true, true, 1, "female", true), "Person IsPersonFemale=false -> male (even if managing women's team)");
            Check(GenderFlagHelper.IsFemaleValue(null, null, true, null, null, true), "Person Gender bool=true -> female");

            // Club / Team / Competition: IsWomenFootballRelated is authoritative; numeric Gender 1=Male, 2=Female
            Check(GenderFlagHelper.IsFemaleValue(null, true, null, null, null, false), "Club IsWomenFootballRelated=true -> women");
            Check(!GenderFlagHelper.IsFemaleValue(null, false, null, 2L, "female", false), "Club IsWomenFootballRelated=false -> men (authoritative)");
            Check(GenderFlagHelper.IsFemaleValue(null, null, true, null, null, false), "Club Gender bool=true -> women");
            Check(!GenderFlagHelper.IsFemaleValue(null, null, null, 1L, null, false), "FM27 Gender int=1 (Male) must NOT be treated as female");
            Check(GenderFlagHelper.IsFemaleValue(null, null, null, 2L, null, false), "FM27 Gender int=2 (Female) -> women");
            Check(!GenderFlagHelper.IsFemaleValue(null, false, false, 0L, null, false), "Club Gender=0/false -> men");
            Check(GenderFlagHelper.IsFemaleValue(null, null, null, null, "Women", false), "Club Gender string=Women -> women");
            Check(GenderFlagHelper.IsFemaleValue(null, null, null, null, "Nữ", false), "Club Gender string=Nữ -> women");

            // Filter matching
            Check(GenderFlagHelper.MatchesGenderFilter(true, ""), "Empty gender filter passes female");
            Check(GenderFlagHelper.MatchesGenderFilter(false, "all"), "'all' passes male");
            Check(GenderFlagHelper.MatchesGenderFilter(true, "female"), "'female' passes female");
            Check(!GenderFlagHelper.MatchesGenderFilter(false, "female"), "'female' rejects male");
            Check(GenderFlagHelper.MatchesGenderFilter(false, "male"), "'male' passes male");
            Check(!GenderFlagHelper.MatchesGenderFilter(true, "male"), "'male' rejects female");

            // Similar player gender default ('same') vs override
            Check(GenderFlagHelper.MatchesSimilarGender(false, false, null), "Similar default matches male->male");
            Check(!GenderFlagHelper.MatchesSimilarGender(true, false, null), "Similar default rejects female for male source");
            Check(GenderFlagHelper.MatchesSimilarGender(true, true, "same"), "Similar 'same' matches female->female");
            Check(GenderFlagHelper.MatchesSimilarGender(true, false, "all"), "Similar 'all' allows cross-gender when requested");
        }

        private static void TestGameToolsAndExtendedDbTables()
        {
            // All 29 FM.UI.DatabaseTableType tables exposed
            Equal(29, BargainsHelper.ExtendedTables.Length, "ExtendedTables exposes all 29 DatabaseTableType tables");
            var seenTt = new HashSet<int>();
            foreach (var t in BargainsHelper.ExtendedTables)
                Check(seenTt.Add(t.TableType), $"Unique DatabaseTableType {t.TableType} ({t.Key})");
            Check(seenTt.Contains(24), "ExtendedTables includes Team (24)");
            Check(seenTt.Contains(47), "ExtendedTables includes LocalRegion (47)");
            Check(seenTt.Contains(41), "ExtendedTables includes CurrencyRecord (41)");
            Check(seenTt.Contains(14), "ExtendedTables includes PlayingHistory (14)");
            Check(seenTt.Contains(26), "ExtendedTables includes CompHistory (26)");

            // Dual-role Player-Coach detection
            Check(GameToolsHelper.HasStaffAbilities(120, 150), "HasStaffAbilities true when NCA/NPA > 0");
            Check(!GameToolsHelper.HasStaffAbilities(0, 0), "HasStaffAbilities false when both 0");
            Check(GameToolsHelper.ShouldLoadStaffSections(true, 110, 140), "Player-Coach loads StaffDetailsSections");
            Check(!GameToolsHelper.ShouldLoadStaffSections(true, 0, 0), "Pure Player skips StaffDetailsSections");
            Check(GameToolsHelper.ShouldLoadStaffSections(false, 0, 0), "Staff always loads StaffDetailsSections");

            // Forced Results validation
            Check(GameToolsHelper.TryValidateForcedScore("3", out int s3, out _) && s3 == 3, "Valid score 3");
            Check(GameToolsHelper.TryValidateForcedScore("0", out int s0, out _) && s0 == 0, "Valid score 0");
            Check(!GameToolsHelper.TryValidateForcedScore("-1", out _, out _), "Rejects negative score");
            Check(!GameToolsHelper.TryValidateForcedScore("99", out _, out _), "Rejects out-of-range score");
            Check(GameToolsHelper.TryValidateForcedResultOp("add", out var opAdd) && opAdd == "add", "ForcedResult op add");
            Check(GameToolsHelper.TryValidateForcedResultOp("remove", out _), "ForcedResult op remove");
            Check(!GameToolsHelper.TryValidateForcedResultOp("drop_db", out _), "Rejects unknown ForcedResult op");

            // Store, Tactics, Dynamics, Finances, Training, Shortlists, Leagues ops
            Check(GameToolsHelper.TryValidateStoreOp("unlock_all_achievements", out _), "Store op unlock_all_achievements");
            Check(GameToolsHelper.TryValidateTacticsEditOp("quick_pick_best_xi", out _), "Tactics op quick_pick_best_xi");
            Check(GameToolsHelper.TryValidateTacticsEditOp("set_piece_auto_takers", out _), "Tactics op set_piece_auto_takers");
            Check(GameToolsHelper.TryValidateDynamicsEditOp("add_mentoring_group", out _), "Dynamics op add_mentoring_group");
            Check(GameToolsHelper.TryValidateFinancesEditOp("adjust_budget", out _), "Finances op adjust_budget");
            Check(GameToolsHelper.TryValidateFinancesEditOp("cancel_affiliate", out _), "Finances op cancel_affiliate");
            Check(GameToolsHelper.TryValidateTrainingActionOp("copy_week", out _), "Training op copy_week");
            Check(GameToolsHelper.TryValidateShortlistOp("create", out _), "Shortlist op create");
            Check(GameToolsHelper.TryValidateLeagueOp("add_league", out _), "League op add_league");
            Check(GameToolsHelper.TryValidateLeagueOp("edit_manager_appearance", out _), "League op edit_manager_appearance");
            Equal(182, GameToolsHelper.ClampYouthPa(0), "ClampYouthPa default 182");
            Equal(200, GameToolsHelper.ClampYouthPa(250), "ClampYouthPa cap 200");
            Equal(100, GameToolsHelper.ClampSliderPct(125.4), "ClampSliderPct cap 100");
            Equal(0, GameToolsHelper.ClampSliderPct(-12.0), "ClampSliderPct floor 0");

            // Route safety verification
            Check(BridgeController.IsNativeReadEndpointPath("/api/forced-results"), "Read gate covers /api/forced-results");
            Check(BridgeController.IsNativeReadEndpointPath("/api/store"), "Read gate covers /api/store");
            Check(BridgeController.IsNativeReadEndpointPath("/api/club/extras"), "Read gate covers /api/club/extras");

            // YouthBoost & Interactive Edit RAM specs resolve cleanly against RamFieldRegistry
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "attributes", "player_pa", PersonRamClass.ActualPlayer) != null, "YouthBoost RAM resolves player_pa");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "attributes", "determination", PersonRamClass.ActualPlayer) != null, "YouthBoost RAM resolves determination");
            Check(RamFieldRegistry.Resolve("Sections", "details", "professionalism", PersonRamClass.ActualPlayer) != null, "YouthBoost RAM resolves professionalism");
            Check(RamFieldRegistry.Resolve("Sections", "details", "ambition", PersonRamClass.ActualPlayer) != null, "YouthBoost RAM resolves ambition");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "attributes", "consistency", PersonRamClass.ActualPlayer) != null, "YouthBoost RAM resolves consistency");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "attributes", "important matches", PersonRamClass.ActualPlayer) != null, "YouthBoost RAM resolves important matches");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "attributes", "natural fitness", PersonRamClass.ActualPlayer) != null, "Freeze Preset RAM resolves natural fitness");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "fitness", "condition", PersonRamClass.ActualPlayer) != null, "LiveMatch RAM resolves condition");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "fitness", "sharpness", PersonRamClass.ActualPlayer) != null, "LiveMatch RAM resolves sharpness");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "fitness", "fatigue", PersonRamClass.ActualPlayer) != null, "LiveMatch RAM resolves fatigue");
            Check(RamFieldRegistry.Resolve("PlayerAttributeSections", "fitness", "morale", PersonRamClass.ActualPlayer) != null, "LiveMatch RAM resolves morale");
        }

        private static void TestGamePluginRealPeSelfResolution()
        {
            string fmRoot = Environment.GetEnvironmentVariable("FM27_ROOT");
            if (string.IsNullOrWhiteSpace(fmRoot))
                fmRoot = @"B:\_AntiDenuvo\Football Manager 27";
            string gamePluginPath = Path.Combine(fmRoot, "fm_Data", "Plugins", "x86_64", "game_plugin.dll");
            if (!File.Exists(gamePluginPath))
            {
                Console.WriteLine("SKIP TestGamePluginRealPeSelfResolution: game_plugin.dll not found at " + gamePluginPath);
                return;
            }

            // RVAs are build-specific. Keep the original regression baseline for other builds.
            string build = System.Diagnostics.FileVersionInfo.GetVersionInfo(gamePluginPath).ProductVersion;
            bool is2721 = build == "27.2.1+2536568";
            Console.WriteLine($"[PE Self-Resolve] game_plugin build={build}");

            using (var src = new FilePeImageSource(gamePluginPath))
            {
                var layout = GamePluginPeResolver.Resolve(src);
                Console.WriteLine($"[PE Self-Resolve] valid={layout.IsValid} ms={layout.ResolutionMs} db=0x{layout.DatabaseInstanceRva:X} personTbl=+0x{layout.PersonTableOffset:X} vec=+0x{layout.PersonTableVecOffset:X} personVt=0x{layout.PersonDbTableVtableRva:X} pdVt=0x{layout.PlayingDataVtableRva:X} err='{layout.Error}'");
                Check(layout.IsValid, "Real game_plugin.dll PE+RTTI self-resolution succeeds", layout.Error);
                Equal(is2721 ? 0x58D95C8U : 0x587B7B8U, layout.DatabaseInstanceRva, "Dynamically resolved DATABASE RVA");
                Equal(0x68, layout.PersonTableOffset, "Dynamically resolved PersonTableOffset == 0x68");
                Equal(0x80, layout.PersonTableVecOffset, "Dynamically resolved PersonTableVecOffset == 0x80");
                Equal(is2721 ? 0x4E44118U : 0x4DE8D28U, layout.PersonDbTableVtableRva, "Dynamically resolved DATABASE_TABLE<PERSON> vtable");
                Equal(is2721 ? 0x4CF4508U : 0x4C9A2F8U, layout.PlayingDataVtableRva, "Dynamically resolved PLAYING_DATA vtable");
                Check(layout.ActualPlayerTypeDescRva > 0, "Resolved ACTUAL_PLAYER RTTI TD");
                Check(layout.ActualNonPlayerTypeDescRva > 0, "Resolved ACTUAL_NON_PLAYER RTTI TD");
                Check(layout.HumanNonPlayerTypeDescRva > 0, "Resolved HUMAN_NON_PLAYER RTTI TD");
                Check(layout.PlayerAndNonPlayerTypeDescRva > 0, "Resolved ACTUAL_PLAYER_AND_NON_PLAYER RTTI TD");

                // v7.0 Extended Multi-Table PE Self-Resolution checks on real game_plugin.dll
                Console.WriteLine($"[PE Extended Tables] club=+0x{layout.ClubTableOffset:X}(vt=0x{layout.ClubDbTableVtableRva:X}) comp=+0x{layout.CompTableOffset:X}(vt=0x{layout.CompDbTableVtableRva:X}) nation=+0x{layout.NationTableOffset:X}(vt=0x{layout.NationDbTableVtableRva:X}) stadium=+0x{layout.StadiumTableOffset:X}(vt=0x{layout.StadiumDbTableVtableRva:X})");
                Check(layout.HasClubTable, "Real PE resolved DATABASE_TABLE<CLUB>");
                Equal(0x10, layout.ClubTableOffset, "ClubTableOffset == 0x10");
                Equal(0x80, layout.ClubTableVecOffset, "ClubTableVecOffset == 0x80");
                Equal(is2721 ? 0x4E43CB8U : 0x4DE88C8U, layout.ClubDbTableVtableRva, "ClubDbTableVtableRva");
                Check(layout.ClubTypeDescRva > 0, "Resolved CLUB RTTI TD");
                Check(layout.ClubFinanceTypeDescRva > 0, "Resolved CLUB_FINANCE RTTI TD");

                Check(layout.HasCompTable, "Real PE resolved DATABASE_TABLE<COMP>");
                Equal(0x18, layout.CompTableOffset, "CompTableOffset == 0x18");
                Equal(0x80, layout.CompTableVecOffset, "CompTableVecOffset == 0x80");
                Equal(is2721 ? 0x4E43D28U : 0x4DE8938U, layout.CompDbTableVtableRva, "CompDbTableVtableRva");
                Check(layout.CompTypeDescRva > 0, "Resolved COMP RTTI TD");

                Check(layout.HasNationTable, "Real PE resolved DATABASE_TABLE<NATION>");
                Equal(0x28, layout.NationTableOffset, "NationTableOffset == 0x28");
                Equal(0x80, layout.NationTableVecOffset, "NationTableVecOffset == 0x80");
                Equal(is2721 ? 0x4E43E08U : 0x4DE8A18U, layout.NationDbTableVtableRva, "NationDbTableVtableRva");
                Check(layout.NationTypeDescRva > 0, "Resolved NATION RTTI TD");
                Check(layout.NationalTeamContainerTypeDescRva > 0, "Resolved NATIONAL_TEAM_CONTAINER RTTI TD");

                Check(layout.HasStadiumTable, "Real PE resolved DATABASE_TABLE<STADIUM>");
                Equal(0x80, layout.StadiumTableOffset, "StadiumTableOffset == 0x80");
                Equal(0x80, layout.StadiumTableVecOffset, "StadiumTableVecOffset == 0x80");
                Equal(is2721 ? 0x4E44268U : 0x4DE8E78U, layout.StadiumDbTableVtableRva, "StadiumDbTableVtableRva");
                Check(layout.StadiumTypeDescRva > 0, "Resolved STADIUM RTTI TD");

                Console.WriteLine($"[PE Language Table] lang=+0x{layout.LanguageTableOffset:X}(vt=0x{layout.LanguageDbTableVtableRva:X}, idxVec=+0x{layout.LanguageTableIndexVecOffset:X}, uidVec=+0x{layout.LanguageTableVecOffset:X}, td=0x{layout.LanguageTypeDescRva:X})");
                Check(layout.HasLanguageTable, "Real PE resolved DATABASE_TABLE<LANGUAGE>");
                Equal(0x50, layout.LanguageTableOffset, "LanguageTableOffset == 0x50");
                Equal(0x60, layout.LanguageTableIndexVecOffset, "LanguageTableIndexVecOffset == 0x60");
                Equal(0x80, layout.LanguageTableVecOffset, "LanguageTableVecOffset == 0x80");
                Equal(is2721 ? 0x4E43FC8U : 0x4DE8BD8U, layout.LanguageDbTableVtableRva, "LanguageDbTableVtableRva");
                Check(layout.LanguageTypeDescRva > 0, "Resolved LANGUAGE RTTI TD");

                Console.WriteLine($"[PE Phase 3 Injury Table] injury=+0x{layout.InjuryTableOffset:X}(vt=0x{layout.InjuryDbTableVtableRva:X}, idxVec=+0x{layout.InjuryTableIndexVecOffset:X}, uidVec=+0x{layout.InjuryTableVecOffset:X}, td=0x{layout.InjuryTypeDescRva:X})");
                Check(layout.HasInjuryTable, "Real PE resolved DATABASE_TABLE<INJURY>");
                Equal(0x40, layout.InjuryTableOffset, "InjuryTableOffset == 0x40");
                Equal(0x60, layout.InjuryTableIndexVecOffset, "InjuryTableIndexVecOffset == 0x60");
                Equal(0x80, layout.InjuryTableVecOffset, "InjuryTableVecOffset == 0x80");
                Equal(is2721 ? 0x4E43EE8U : 0x4DE8AF8U, layout.InjuryDbTableVtableRva, "InjuryDbTableVtableRva");
                Check(layout.InjuryTypeDescRva > 0, "Resolved INJURY RTTI TD");
                Check(layout.ContractTypeDescRva > 0, "Resolved CONTRACT RTTI TD");
                Check(layout.FullContractTypeDescRva > 0, "Resolved FULL_CONTRACT RTTI TD");
                Check(layout.BasicContractTypeDescRva > 0, "Resolved BASIC_CONTRACT RTTI TD");
                Check(layout.LoanContractTypeDescRva > 0, "Resolved LOAN_CONTRACT RTTI TD");
            }
        }

        private static void TestExtendedMultiTableRamAndNativeActions()
        {
            // 1. ExtendedRamFieldRegistry parsing & alias coverage
            Check(ExtendedRamFieldRegistry.TryParseEntityKind("club", out var kClub) && kClub == ExtendedRamEntityKind.Club, "Parse club kind");
            Check(ExtendedRamFieldRegistry.TryParseEntityKind("nation", out var kNat) && kNat == ExtendedRamEntityKind.Nation, "Parse nation kind");
            Check(ExtendedRamFieldRegistry.TryParseEntityKind("stadium", out var kStad) && kStad == ExtendedRamEntityKind.Stadium, "Parse stadium kind");
            Check(ExtendedRamFieldRegistry.TryParseEntityKind("competition", out var kComp) && kComp == ExtendedRamEntityKind.Competition, "Parse competition kind");
            Check(ExtendedRamFieldRegistry.TryParseEntityKind("person_ext", out var kPext) && kPext == ExtendedRamEntityKind.PersonExt, "Parse person_ext kind");
            Check(!ExtendedRamFieldRegistry.TryParseEntityKind("bogus", out _), "Reject bogus entityKind");

            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Club, "balance", out var fBal) && fBal.Offset == 0x0C && fBal.Target == ExtendedRamFieldTarget.ClubFinancePtr, "Club balance spec");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Club, "ngân sách chuyển nhượng", out var fTb) && fTb.Key == "transfer_budget" && fTb.Offset == 0x7C4, "Club Vietnamese transfer budget alias");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Club, "training_facilities", out var fTf) && fTf.Offset == 0x120 && fTf.Target == ExtendedRamFieldTarget.ClubExtraPtr, "Club training_facilities spec via ClubExtraPtr");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Club, "reputation", out var fCrep) && fCrep.Target == ExtendedRamFieldTarget.MainTeamPtr && fCrep.Offset == 0xA8, "Club mainTeam reputation spec");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "youth_rating", out var fNyr) && fNyr.Offset == 0x86C && fNyr.Target == ExtendedRamFieldTarget.NationContainerPtr, "Nation youth_rating spec via NationContainerPtr");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "reputation", out var fNrep) && fNrep.Offset == 0xA8 && fNrep.Target == ExtendedRamFieldTarget.NationContainerMainTeamPtr, "Nation reputation spec via NationContainerMainTeamPtr");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Stadium, "covered", out var fCov) && fCov.Offset == 0xB6 && fCov.BitMask == 0x01, "Stadium covered bitmask spec");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Stadium, "undersoil_heating", out var fHeat) && fHeat.Offset == 0xB6 && fHeat.BitMask == 0x02, "Stadium undersoil_heating bitmask spec");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Competition, "reputation", out var fCompRep) && fCompRep.Offset == 0x188 && fCompRep.MaxValue == 200, "Comp reputation spec (0..200)");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.PersonExt, "dob_year", out var fDob) && fDob.Offset == 0x62 && fDob.Target == ExtendedRamFieldTarget.ActualPersonSubObj, "PersonExt dob_year spec");
            Equal(200, ExtendedRamFieldRegistry.ClampValue(fNyr, 999), "Clamp Nation youth_rating max 200");
            Equal(1, ExtendedRamFieldRegistry.ClampValue(fNyr, -5), "Clamp Nation youth_rating min 1");
            Equal(200, ExtendedRamFieldRegistry.ClampValue(fCompRep, 9999), "Clamp Comp reputation max 200");
            Check(!ExtendedRamFieldRegistry.IsLivePreValueSaneForWrite(fTf, -80), "Pre-write sanity rejects pointer-byte garbage (-80) on 1..20 field");
            Check(ExtendedRamFieldRegistry.IsLivePreValueSaneForWrite(fTf, 14), "Pre-write sanity accepts valid 1..20 field");
            Check(!ExtendedRamFieldRegistry.IsLivePreValueSaneForWrite(fNyr, 446), "Pre-write sanity rejects out-of-domain youth_rating (446)");

            // 2. Synthetic in-memory multi-table RAM batch tests (CLUB + NATION + STADIUM + COMP + PERSON_EXT)
            var mem = new SyntheticRamAccessor();
            long modBase = 0x180000000L;
            mem.Allocate(modBase, 0x20000, readOnly: true); // Synthetic game_plugin.dll module space
            long heap = 0x200000000L;
            mem.Allocate(heap, 0x40000, readOnly: false); // Synthetic writable heap

            var layout = new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)modBase,
                SizeOfImage = 0x20000,
                DatabaseInstanceRva = 0x1000,
                PersonTableOffset = 0x68,
                PersonTableVecOffset = 0x80,
                PersonDbTableVtableRva = 0x2000,
                PlayingDataVtableRva = 0x2100,
                ActualPlayerTypeDescRva = 0x3000,
                ClubTableOffset = 0x10,
                ClubTableVecOffset = 0x80,
                ClubDbTableVtableRva = 0x2200,
                ClubTypeDescRva = 0,
                ClubFinanceTypeDescRva = 0,
                CompTableOffset = 0x18,
                CompTableVecOffset = 0x80,
                CompDbTableVtableRva = 0x2300,
                NationTableOffset = 0x28,
                NationTableVecOffset = 0x80,
                NationDbTableVtableRva = 0x2400,
                StadiumTableOffset = 0x80,
                StadiumTableVecOffset = 0x80,
                StadiumDbTableVtableRva = 0x2500
            };

            // Helper to wire a synthetic DATABASE_TABLE<T> with 1 record
            void WireTable(int tblOff, uint vtRva, long tblAddr, long vecAddr, long arrAddr, long recAddr, int dbIdx, uint uid)
            {
                mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + tblOff), tblAddr);
                mem.PutInt64(new IntPtr(tblAddr), modBase + vtRva);
                mem.PutInt64(new IntPtr(tblAddr + 0x80), vecAddr);
                mem.PutInt64(new IntPtr(vecAddr), arrAddr);
                mem.PutInt64(new IntPtr(vecAddr + 8), arrAddr + 8);
                mem.PutInt64(new IntPtr(arrAddr), recAddr);
                mem.PutInt32(new IntPtr(recAddr + 0x08), dbIdx);
                mem.PutInt32(new IntPtr(recAddr + 0x0C), unchecked((int)uid));
            }

            // CLUB (uid=680): balance=10M, transfer=5M, CLUB_EXTRA(+0x100) facilities=(14,15,16,17,18), rep=7500
            long clubAddr = heap + 0x1000;
            long clubExtraAddr = heap + 0x1800;
            long clubFinAddr = heap + 0x2000;
            long clubTeamsArr = heap + 0x3000;
            long clubMainTeam = heap + 0x3100;
            WireTable(layout.ClubTableOffset, layout.ClubDbTableVtableRva, heap + 0x0100, heap + 0x0200, heap + 0x0300, clubAddr, 0, 680);
            mem.PutInt64(new IntPtr(clubAddr + 0x100), clubExtraAddr);
            mem.PutInt64(new IntPtr(clubAddr + 0x150), clubFinAddr);
            mem.PutInt64(new IntPtr(clubAddr + 0x18), clubTeamsArr);
            mem.PutInt64(new IntPtr(clubAddr + 0x20), clubTeamsArr + 8);
            mem.PutInt64(new IntPtr(clubTeamsArr), clubMainTeam);
            mem.PutInt32(new IntPtr(clubFinAddr + 0x0C), 10_000_000);
            mem.PutInt32(new IntPtr(clubFinAddr + 0x7C4), 5_000_000);
            mem.WriteByte(new IntPtr(clubExtraAddr + 0x120), 14); // training_facilities
            mem.WriteByte(new IntPtr(clubExtraAddr + 0x121), 15); // club_morale
            mem.WriteByte(new IntPtr(clubExtraAddr + 0x12B), 16); // youth_facilities
            mem.WriteByte(new IntPtr(clubExtraAddr + 0x12C), 17); // junior_coaching
            mem.WriteByte(new IntPtr(clubExtraAddr + 0x12D), 18); // youth_recruitment
            mem.WriteInt16(new IntPtr(clubMainTeam + 0xA8), 7500);

            // NATION (uid=765) -> NATIONAL_TEAM_CONTAINER* at *(NATION+0x108) with RTTI + teams vec + fields
            long natAddr = heap + 0x4000;
            long ntcAddr = heap + 0x4800;
            long natTeamsArr = heap + 0x5800;
            long natMainTeam = heap + 0x5900;
            long ntcVt = modBase + 0x4700;
            long ntcCol = modBase + 0x4800;
            layout.NationalTeamContainerTypeDescRva = 0x3200;
            mem.PutInt32(new IntPtr(ntcCol + 0), 1);
            mem.PutInt32(new IntPtr(ntcCol + 12), (int)layout.NationalTeamContainerTypeDescRva);
            mem.PutInt64(new IntPtr(ntcVt - 8), ntcCol);
            WireTable(layout.NationTableOffset, layout.NationDbTableVtableRva, heap + 0x0400, heap + 0x0500, heap + 0x0600, natAddr, 0, 765);
            mem.PutInt64(new IntPtr(natAddr + 0x108), ntcAddr);
            mem.PutInt64(new IntPtr(ntcAddr), ntcVt);
            mem.PutInt64(new IntPtr(ntcAddr + 0x18), natTeamsArr);
            mem.PutInt64(new IntPtr(ntcAddr + 0x20), natTeamsArr + 8);
            mem.PutInt64(new IntPtr(natTeamsArr), natMainTeam);
            mem.WriteInt16(new IntPtr(natMainTeam + 0xA8), 8200);
            mem.WriteInt16(new IntPtr(ntcAddr + 0x86C), 88);
            mem.WriteByte(new IntPtr(ntcAddr + 0x87D), 2);
            mem.WriteByte(new IntPtr(ntcAddr + 0x87F), 1);
            mem.WriteByte(new IntPtr(ntcAddr + 0x883), 12);
            mem.WriteByte(new IntPtr(ntcAddr + 0x88A), 2);

            // Helper to write a synthetic sicore::STRING (refCount at ptr-4, byteLen at ptr+0, UTF-8 + NUL at ptr+4)
            void PutSiCoreString(long fieldSlotAddr, long bufBaseAddr, string val)
            {
                byte[] utf8 = System.Text.Encoding.UTF8.GetBytes(val);
                mem.PutInt32(new IntPtr(bufBaseAddr), 1); // refCount
                mem.PutInt32(new IntPtr(bufBaseAddr + 4), utf8.Length);
                for (int bi = 0; bi < utf8.Length; bi++)
                    mem.WriteByte(new IntPtr(bufBaseAddr + 8 + bi), utf8[bi]);
                mem.WriteByte(new IntPtr(bufBaseAddr + 8 + utf8.Length), 0);
                mem.PutInt64(new IntPtr(fieldSlotAddr), bufBaseAddr + 4);
            }

            // STADIUM (uid=900): name="Old Trafford", capacity=40000, flags=0x01 (covered=1, heating=0)
            long stadAddr = heap + 0x6000;
            WireTable(layout.StadiumTableOffset, layout.StadiumDbTableVtableRva, heap + 0x0700, heap + 0x0800, heap + 0x0900, stadAddr, 0, 900);
            PutSiCoreString(stadAddr + 0x40, heap + 0x6400, "Old Trafford");
            mem.PutInt32(new IntPtr(stadAddr + 0x7C), 40000);
            mem.WriteByte(new IntPtr(stadAddr + 0xB6), 0x01);

            // COMP (uid=11): name="Premier League", reputation=189 (0..200 scale!), extraOfficials=0
            long compAddr = heap + 0x7000;
            WireTable(layout.CompTableOffset, layout.CompDbTableVtableRva, heap + 0x0A00, heap + 0x0B00, heap + 0x0C00, compAddr, 0, 11);
            PutSiCoreString(compAddr + 0x40, heap + 0x7400, "Premier League");
            mem.WriteInt16(new IntPtr(compAddr + 0x188), 189);
            mem.WriteByte(new IntPtr(compAddr + 0xFB), 0);

            // ACTUAL_PLAYER (uid=1001) + vbtable[2] -> ACTUAL_PERSON subobj (dob_year=1996, intl_caps=25)
            long apFullObj = heap + 0x8000;
            long personSubObj = apFullObj + 0x288;
            long actualPersonSubObj = apFullObj + 0x300;
            long personVt = modBase + 0x4000;
            long personCol = modBase + 0x4100;
            long vbTable = modBase + 0x4200;
            mem.PutInt32(new IntPtr(personCol + 0), 1);
            mem.PutInt32(new IntPtr(personCol + 4), 0x288);
            mem.PutInt32(new IntPtr(personCol + 12), (int)layout.ActualPlayerTypeDescRva);
            mem.PutInt64(new IntPtr(personVt - 8), personCol);
            mem.PutInt32(new IntPtr(vbTable + 8), 0x300 - 0x08); // delta from vbptr(fullObj+8) to actualPerson(fullObj+0x300)
            mem.PutInt64(new IntPtr(apFullObj + 0x08), vbTable);
            mem.PutInt64(new IntPtr(apFullObj + 0x148), modBase + layout.PlayingDataVtableRva);
            mem.PutInt64(new IntPtr(personSubObj), personVt);
            mem.WriteInt16(new IntPtr(actualPersonSubObj + 0x60), 120); // dayOfYear
            mem.WriteInt16(new IntPtr(actualPersonSubObj + 0x62), 1996); // dobYear
            mem.WriteInt16(new IntPtr(actualPersonSubObj + 0x10C), 25); // intlCaps
            WireTable(layout.PersonTableOffset, layout.PersonDbTableVtableRva, heap + 0x0D00, heap + 0x0E00, heap + 0x0F00, personSubObj, 0, 1001);

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(modBase), layout);

            Equal(1, engine.TryGetEntityCount(ExtendedRamEntityKind.Club), "Synthetic Club table count == 1");
            Equal(1, engine.TryGetEntityCount(ExtendedRamEntityKind.Nation), "Synthetic Nation table count == 1");
            Equal(1, engine.TryGetEntityCount(ExtendedRamEntityKind.Stadium), "Synthetic Stadium table count == 1");
            Equal(1, engine.TryGetEntityCount(ExtendedRamEntityKind.Competition), "Synthetic Comp table count == 1");

            // Club writes (~1ms)
            var clubSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Club, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 680, Field = "balance", Value = "250000000", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 680, Field = "training_facilities", Value = "20", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 680, Field = "reputation", Value = "9500", Mode = "set" }
            }, false);
            Check(clubSum.Ok && clubSum.Applied == 3, "Club extended RAM writes 3/3");
            Equal(250_000_000, mem.ReadInt32(new IntPtr(clubFinAddr + 0x0C)), "Club balance updated in RAM");
            Equal(20, (int)mem.ReadByte(new IntPtr(clubExtraAddr + 0x120)), "Club training_facilities updated via CLUB_EXTRA(+0x100)");
            Equal(9500, (int)mem.ReadInt16(new IntPtr(clubMainTeam + 0xA8)), "Club main team reputation updated in RAM");

            // Nation write (~1ms) via NATIONAL_TEAM_CONTAINER*(+0x108)
            var natSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Nation, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "youth_rating", Value = "200", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "reputation", Value = "9100", Mode = "set" }
            }, false);
            Check(natSum.Ok && natSum.Applied == 2, "Nation extended RAM write 2/2 via NATIONAL_TEAM_CONTAINER");
            Equal(200, (int)mem.ReadInt16(new IntPtr(ntcAddr + 0x86C)), "Nation youth_rating updated to 200");
            Equal(9100, (int)mem.ReadInt16(new IntPtr(natMainTeam + 0xA8)), "Nation main team reputation updated to 9100");

            // Stadium bitmask write: enable undersoil_heating (bit 1) while preserving covered (bit 0)!
            var stadSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Stadium, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 900, Field = "capacity", Value = "90000", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 900, Field = "undersoil_heating", Value = "1", Mode = "set" }
            }, false);
            Check(stadSum.Ok && stadSum.Applied == 2, "Stadium extended RAM write 2/2");
            Equal(90000, mem.ReadInt32(new IntPtr(stadAddr + 0x7C)), "Stadium capacity updated to 90000");
            Equal(0x03, (int)mem.ReadByte(new IntPtr(stadAddr + 0xB6)), "Stadium flags preserved covered(0x01) + set heating(0x02) == 0x03");

            // RAM full-table name search (Stadium + Competition via sicore::STRING at +0x40)
            Check(engine.TrySearchEntitiesInRam(ExtendedRamEntityKind.Stadium, "trafford", 10, out var stadHits, out _, out _) && stadHits.Count == 1 && stadHits[0].Uid == 900 && stadHits[0].Name == "Old Trafford", "RAM Stadium search finds Old Trafford");
            Check(engine.TrySearchEntitiesInRam(ExtendedRamEntityKind.Competition, "premier", 10, out var compHits, out _, out _) && compHits.Count == 1 && compHits[0].Uid == 11 && compHits[0].Name == "Premier League", "RAM Comp search finds Premier League");

            // Comp write (reputation scale 0..200!)
            var compSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Competition, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 11, Field = "reputation", Value = "200", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 11, Field = "uses_extra_officials", Value = "true", Mode = "set" }
            }, false);
            Check(compSum.Ok && compSum.Applied == 2, "Comp extended RAM write 2/2");
            Equal(200, (int)mem.ReadInt16(new IntPtr(compAddr + 0x188)), "Comp reputation updated to 200");
            Equal(1, (int)mem.ReadByte(new IntPtr(compAddr + 0xFB)), "Comp uses_extra_officials updated");

            // PersonExt: shift DOB year +4 (rejuvenate 4 years) + read-only rejection check
            var pextSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.PersonExt, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 1001, Field = "dob_year", Value = "4", Mode = "add" },
                new ExtendedRamBatchRequestItem { Uid = 1001, Field = "intl_caps", Value = "50", Mode = "enforce_min" }
            }, false);
            Check(pextSum.Ok && pextSum.Applied == 2, "PersonExt RAM write 2/2");
            Equal(2000, (int)mem.ReadInt16(new IntPtr(actualPersonSubObj + 0x62)), "PersonExt dob_year shifted 1996 -> 2000");
            Equal(50, (int)mem.ReadInt16(new IntPtr(actualPersonSubObj + 0x10C)), "PersonExt intl_caps enforced to 50");

            // Read-only mode allows read, blocks write!
            var roSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Nation, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "youth_rating", Mode = "read" },
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "youth_rating", Value = "50", Mode = "set" }
            }, true);
            Equal(1, roSum.ReadCount, "Read-only mode allows extended RAM read");
            Equal(0, roSum.Applied, "Read-only mode blocks extended RAM write");
            Equal(1, roSum.FallbackNeeded, "Read-only blocked write counted in FallbackNeeded");
            Equal(200, (int)mem.ReadInt16(new IntPtr(ntcAddr + 0x86C)), "Read-only mode left RAM untouched");

            // Pre-write cluster & domain sanity gate: corrupt CLUB_EXTRA(+0x120) with pointer-like byte (-80) -> MUST REFUSE WRITE!
            mem.WriteByte(new IntPtr(clubExtraAddr + 0x120), unchecked((byte)(sbyte)-80));
            var badClusterSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Club, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 680, Field = "training_facilities", Value = "20", Mode = "set" }
            }, false);
            Equal(0, badClusterSum.Applied, "Corrupt CLUB_EXTRA cluster blocked write (0 applied)");
            Equal(1, badClusterSum.FallbackNeeded, "Corrupt CLUB_EXTRA cluster routed to FallbackNeeded");
            Equal(unchecked((byte)(sbyte)-80), mem.ReadByte(new IntPtr(clubExtraAddr + 0x120)), "Corrupt byte left 100% untouched");
            mem.WriteByte(new IntPtr(clubExtraAddr + 0x120), 20); // restore clean

            // Corrupt Nation RTTI -> MUST REFUSE!
            mem.PutInt32(new IntPtr(ntcCol + 12), 0x9999);
            var badNtcSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Nation, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "youth_rating", Value = "150", Mode = "set" }
            }, false);
            Equal(0, badNtcSum.Applied, "Mismatched NATIONAL_TEAM_CONTAINER RTTI refused write");
            Equal(200, (int)mem.ReadInt16(new IntPtr(ntcAddr + 0x86C)), "Mismatched RTTI left RAM untouched");
            mem.PutInt32(new IntPtr(ntcCol + 12), (int)layout.NationalTeamContainerTypeDescRva); // restore clean

            // Corrupt BoolByte (0xB0 instead of 0/1) -> MUST REFUSE WRITE!
            mem.WriteByte(new IntPtr(compAddr + 0xFB), 0xB0);
            var badBoolSum = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Competition, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 11, Field = "uses_extra_officials", Value = "true", Mode = "set" }
            }, false);
            Equal(0, badBoolSum.Applied, "Non-boolean raw byte (0xB0) refused BoolByte write");
            Equal(0xB0, (int)mem.ReadByte(new IntPtr(compAddr + 0xFB)), "Corrupt BoolByte left untouched");
            mem.WriteByte(new IntPtr(compAddr + 0xFB), 1);

            // Verify Stadium capacity edit invalidates RAM name index metric immediately
            Check(engine.TrySearchEntitiesInRam(ExtendedRamEntityKind.Stadium, "trafford", 5, out var stadPostHits, out _, out _)
                && stadPostHits.Count == 1 && stadPostHits[0].Metric == 90000, "RAM Stadium search reflects updated capacity 90000");

            // Verify 4KB page-boundary safety: Stadium record sitting only 0xC0 bytes before end of allocated region!
            long tightPage = 0x300000000L;
            mem.Allocate(tightPage, 0x1000, readOnly: false);
            long edgeStadAddr = tightPage + 0x1000 - 0xC0; // only 0xC0 bytes readable before page end!
            mem.PutInt32(new IntPtr(edgeStadAddr + 0x08), 0);
            mem.PutInt32(new IntPtr(edgeStadAddr + 0x0C), 901);
            PutSiCoreString(edgeStadAddr + 0x40, tightPage + 0x200, "Edge Arena");
            mem.PutInt32(new IntPtr(edgeStadAddr + 0x7C), 55000);
            mem.WriteByte(new IntPtr(edgeStadAddr + 0xB6), 0x01);
            mem.PutInt64(new IntPtr(heap + 0x0900), edgeStadAddr); // swap stadium table entry[0] -> edgeStadAddr
            engine.InvalidateExtendedCaches();
            Check(engine.TrySearchEntitiesInRam(ExtendedRamEntityKind.Stadium, "edge", 5, out var edgeHits, out _, out _)
                && edgeHits.Count == 1 && edgeHits[0].Uid == 901 && edgeHits[0].Metric == 55000, "Page-boundary Stadium (0xC0 from end) searchable in RAM");
            var edgeRead = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Stadium, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 901, Field = "capacity", Mode = "read" }
            }, false);
            Check(edgeRead.Ok && edgeRead.ReadCount == 1 && edgeRead.Results[0].Value == "55000", "Page-boundary Stadium readable via ExecuteExtendedEntityBatch");
            mem.PutInt64(new IntPtr(heap + 0x0900), stadAddr); // restore original
            engine.InvalidateExtendedCaches();

            // 3. NativeActionsHelper validators (A.2, A.3, A.4, A.5) + route gate
            Check(NativeActionsHelper.TryValidateTransferOp("immediate_transfer", out _), "Transfer op immediate_transfer");
            Check(NativeActionsHelper.TryValidateTransferOp("persuade_agent", out _), "Transfer op persuade_agent");
            Check(NativeActionsHelper.TryValidateTransferOp("discard_all_agent_offers", out _), "Transfer op discard_all_agent_offers");
            Check(!NativeActionsHelper.TryValidateTransferOp("invalid_transfer_op", out _), "Rejects invalid transfer op");

            Check(NativeActionsHelper.TryValidateInteractionOp("praise_performance", out _), "Interaction op praise_performance");
            Check(NativeActionsHelper.TryValidateInteractionOp("team_meeting", out _), "Interaction op team_meeting");
            Check(NativeActionsHelper.TryValidateInteractionOp("press_send_assistant", out _), "Interaction op press_send_assistant");
            Check(NativeActionsHelper.TryValidateInteractionOp("bonus_league_high", out _), "Interaction op bonus_league_high");
            Check(NativeActionsHelper.TryValidateInteractionOp("auto_assign_coaches", out _), "Interaction op auto_assign_coaches");
            Check(!NativeActionsHelper.TryValidateInteractionOp("fake_op", out _), "Rejects invalid interaction op");

            Check(NativeActionsHelper.TryValidateScoutingOp("debug_scout_player", out _), "Scouting op debug_scout_player");
            Check(NativeActionsHelper.TryValidateScoutingOp("squad_planner_ask_assistant", out _), "Scouting op squad_planner_ask_assistant");
            Check(NativeActionsHelper.TryValidateScoutingOp("call_up_national", out _), "Scouting op call_up_national");
            Check(NativeActionsHelper.TryValidateScoutingOp("training_clear_schedule", out _), "Scouting op training_clear_schedule");
            Check(!NativeActionsHelper.TryValidateScoutingOp("fake_scout", out _), "Rejects invalid scouting op");

            Check(NativeActionsHelper.TryValidateWorldOp("mark_all_messages_read", out _), "World op mark_all_messages_read");
            Check(NativeActionsHelper.TryValidateWorldOp("go_on_holiday", out _), "World op go_on_holiday");
            Check(NativeActionsHelper.TryValidateWorldOp("apply_all_advice", out _), "World op apply_all_advice");
            Check(NativeActionsHelper.TryValidateWorldOp("confirm_save_game", out _), "World op confirm_save_game");
            Check(!NativeActionsHelper.TryValidateWorldOp("fake_world", out _), "Rejects invalid world op");

            Check(BridgeController.IsNativeReadEndpointPath("/api/ram/tables/status"), "Read gate covers /api/ram/tables/status");
            Check(BridgeController.IsNativeReadEndpointPath("/api/ram/entity/search"), "Read gate covers /api/ram/entity/search");

            // 4. Deep JSON Wire-Format Round-Trip tests (exact frontend JSON -> MiniJson -> ParseExtendedRamBatchItems / NativeActionsHelper)
            string wireClubJson = "{\"entityKind\":\"club\",\"items\":[{\"uid\":680,\"dbIndex\":0,\"field\":\"balance\",\"mode\":\"add\",\"value\":\"200000000\"},{\"uid\":680,\"field\":\"training_facilities\",\"mode\":\"set\",\"value\":\"20\"}],\"expectedSaveGuid\":7777}";
            var parsedWireClub = MiniJson.ParseFlatObject(wireClubJson);
            Check(WriteSafetyGuard.TryExtractExpectedSaveGuid(wireClubJson, out int extractedGuid) && extractedGuid == 7777, "Wire JSON extracts expectedSaveGuid alongside nested items[]");
            var parsedClubItems = BridgeController.ParseExtendedRamBatchItems(parsedWireClub, ExtendedRamEntityKind.Club);
            Equal(2, parsedClubItems.Count, "Parsed 2 nested items[] from wireClubJson");
            Equal(680L, parsedClubItems[0].Uid, "Item[0] uid == 680");
            Equal(0, parsedClubItems[0].DbIndex, "Item[0] dbIndex == 0");
            Equal("balance", parsedClubItems[0].Field, "Item[0] field == balance");
            Equal("add", parsedClubItems[0].Mode, "Item[0] mode == add");
            Equal("200000000", parsedClubItems[0].Value, "Item[0] value == 200000000");
            Equal("training_facilities", parsedClubItems[1].Field, "Item[1] field == training_facilities");

            // Shorthand uids[] + mode:"read" expands to ALL canonical fields!
            string wireShorthandRead = "{\"entityKind\":\"stadium\",\"uid\":900,\"mode\":\"read\"}";
            var parsedStadRead = BridgeController.ParseExtendedRamBatchItems(MiniJson.ParseFlatObject(wireShorthandRead), ExtendedRamEntityKind.Stadium);
            Equal(17, parsedStadRead.Count, "Shorthand stadium read expands to all 17 verified fields");
            Check(parsedStadRead.All(x => x.Uid == 900 && x.Mode == "read"), "All expanded stadium items have uid=900, mode=read");

            // Shorthand uids[] bulk rejuvenate for person_ext
            string wireBulkRejuv = "{\"uids\":[1001,1002,1003],\"field\":\"dob_year\",\"mode\":\"add\",\"value\":\"2\",\"expectedSaveGuid\":999}";
            var parsedRejuv = BridgeController.ParseExtendedRamBatchItems(MiniJson.ParseFlatObject(wireBulkRejuv), ExtendedRamEntityKind.PersonExt);
            Equal(3, parsedRejuv.Count, "Bulk person_ext uids[] parsed 3 items");
            Equal(1003L, parsedRejuv[2].Uid, "Bulk person_ext last uid == 1003");
            Equal("dob_year", parsedRejuv[2].Field, "Bulk person_ext field == dob_year");
            Equal("add", parsedRejuv[2].Mode, "Bulk person_ext mode == add");

            // refKeys[] JSON array parsing in NativeActionsHelper
            string wireBatchAct = "{\"op\":\"debug_scout_player\",\"refKeys\":[\"p_1001\",\"p_db_5_1002\",\"p_1003\"]}";
            var parsedBatchAct = MiniJson.ParseFlatObject(wireBatchAct);
            var parsedRefKeys = NativeActionsHelper.ParseStringListRaw(parsedBatchAct["refKeys"]);
            Equal(3, parsedRefKeys.Count, "NativeActionsHelper parsed 3 refKeys from JSON array");
            Equal("p_db_5_1002", parsedRefKeys[1], "NativeActionsHelper preserved refKeys[1] exactly");

            // Test ActualNonPlayer (vbptrOff = 0x00) & corrupted DOB sanity rejection!
            long npFullObj = heap + 0x9000;
            long npPersonSub = npFullObj + 0x100;
            long npActualPersonSub = npFullObj + 0x180;
            long npVt = modBase + 0x4400;
            long npCol = modBase + 0x4500;
            long npVbTable = modBase + 0x4600;
            layout.ActualNonPlayerTypeDescRva = 0x3100;
            mem.PutInt32(new IntPtr(npCol + 0), 1);
            mem.PutInt32(new IntPtr(npCol + 4), 0x100);
            mem.PutInt32(new IntPtr(npCol + 12), (int)layout.ActualNonPlayerTypeDescRva);
            mem.PutInt64(new IntPtr(npVt - 8), npCol);
            mem.PutInt32(new IntPtr(npVbTable + 8), 0x180); // delta from vbptr(fullObj+0) to actualPerson(fullObj+0x180)
            mem.PutInt64(new IntPtr(npFullObj + 0x00), npVbTable);
            mem.PutInt64(new IntPtr(npPersonSub), npVt);
            mem.WriteInt16(new IntPtr(npActualPersonSub + 0x60), 45);
            mem.WriteInt16(new IntPtr(npActualPersonSub + 0x62), 1978);
            mem.WriteInt16(new IntPtr(npActualPersonSub + 0x10C), 12);
            var resolvedNp = new ResolvedPersonRam
            {
                PersonPtr = new IntPtr(npPersonSub),
                FullObjPtr = new IntPtr(npFullObj),
                RamClass = PersonRamClass.ActualNonPlayer,
                SubObjOffset = 0x100
            };
            Check(engine.TryResolveActualPersonSubObj(resolvedNp, out IntPtr resolvedNpAp, out string npApErr)
                && resolvedNpAp.ToInt64() == npActualPersonSub,
                "ActualNonPlayer vbptr(+0x00)+vbtable[2] resolves ACTUAL_PERSON cleanly", npApErr);

            // Corrupt dobYear to 9999 -> sanity gate MUST refuse!
            mem.WriteInt16(new IntPtr(npActualPersonSub + 0x62), 9999);
            Check(!engine.TryResolveActualPersonSubObj(resolvedNp, out _, out string badDobErr)
                && badDobErr.Contains("actual_person_dob_sanity_failed"),
                "Sanity gate blocks corrupted dobYear=9999 before any read/write", badDobErr);

            // Test SerializeExtendedBatchJson produces valid JSON with expected fields
            string serJson = HybridRamEngine.SerializeExtendedBatchJson(clubSum);
            Check(serJson.Contains("\"ok\":true") && serJson.Contains("\"entityKind\":\"club\"") && serJson.Contains("\"applied\":3"),
                "SerializeExtendedBatchJson includes ok, entityKind, applied");

            // Test BuildExtendedTablesStatusJson includes all 5 tables and supportedFields
            string statusJson = engine.BuildExtendedTablesStatusJson();
            Check(statusJson.Contains("\"person\":{\"ready\":true,\"count\":1")
                && statusJson.Contains("\"club\":{\"ready\":true,\"count\":1")
                && statusJson.Contains("\"nation\":{\"ready\":true,\"count\":1")
                && statusJson.Contains("\"stadium\":{\"ready\":true,\"count\":1")
                && statusJson.Contains("\"competition\":{\"ready\":true,\"count\":1")
                && statusJson.Contains("\"youth_rating\"")
                && statusJson.Contains("\"undersoil_heating\""),
                "BuildExtendedTablesStatusJson reports all 5 tables ready with supportedFields");

            // 5. Person/Player/Staff ExecuteDirectBatch Pre-Write Raw Domain Sanity Gate tests (#2)
            var spFin = RamFieldRegistry.Resolve("PlayerAttributeSections", "", "finishing", PersonRamClass.ActualPlayer);
            var spMor = RamFieldRegistry.Resolve("PlayerAttributeSections", "", "morale", PersonRamClass.ActualPlayer);
            var spCa  = RamFieldRegistry.Resolve("PlayerAttributeSections", "", "player_ca", PersonRamClass.ActualPlayer);
            var spPa  = RamFieldRegistry.Resolve("PlayerAttributeSections", "", "player_pa", PersonRamClass.ActualPlayer);
            var spHgt = RamFieldRegistry.Resolve("Sections", "chi tiết", "height", PersonRamClass.ActualPlayer);
            var spFat = RamFieldRegistry.Resolve("PlayerAttributeSections", "", "fatigue", PersonRamClass.ActualPlayer);
            Check(RamFieldCodec.IsLiveRawValueSaneForWrite(spFin, 85, true), "ByteScaledPlayer raw=85 (scaled) sane");
            Check(!RamFieldCodec.IsLiveRawValueSaneForWrite(spFin, 0xC8, true), "ByteScaledPlayer raw=0xC8 (200) rejected even though DecodeScaledByte clamps to 20");
            Check(RamFieldCodec.IsLiveRawValueSaneForWrite(spFin, 18, false), "ByteScaledPlayer raw=18 (unscaled) sane");
            Check(!RamFieldCodec.IsLiveRawValueSaneForWrite(spFin, 45, false), "ByteScaledPlayer raw=45 (unscaled) rejected");
            Check(RamFieldCodec.IsLiveRawValueSaneForWrite(spMor, 15, false), "ByteDirect morale=15 sane");
            Check(!RamFieldCodec.IsLiveRawValueSaneForWrite(spMor, 0xB0, false), "ByteDirect raw=0xB0 pointer byte rejected");
            Check(RamFieldCodec.IsLiveRawValueSaneForWrite(spPa, -10, false), "Int16Direct dynamic PA=-10 sane");
            Check(RamFieldCodec.IsLiveRawValueSaneForWrite(spHgt, 0, false), "Int16Direct unset height=0 sane");
            Check(RamFieldCodec.IsLiveRawValueSaneForWrite(spFat, -600, false), "Int16Direct fatigue=-600 sane");
            Check(!RamFieldCodec.IsLiveRawValueSaneForWrite(spCa, 28000, false), "Int16Direct corrupt CA=28000 rejected");
            Check(!RamFieldCodec.IsLiveRawValueSaneForWrite(spHgt, 500, false), "Int16Direct corrupt height=500 rejected");

            // End-to-end ExecuteDirectBatch rejects corrupt raw bytes on ACTUAL_PLAYER (uid=1001) with 0 bytes written!
            mem.WriteByte(new IntPtr(apFullObj + RamFieldRegistry.ActualPlayerScaleFlagOffset), unchecked((byte)(sbyte)-1)); // scaled
            mem.WriteByte(new IntPtr(apFullObj + RamFieldRegistry.ActualPlayerAttrBaseOffset + 17), 0xC8); // corrupt finishing raw=200
            mem.WriteInt16(new IntPtr(apFullObj + 0x264), 28000); // corrupt CA=28000
            var corruptBatch = engine.ExecuteDirectBatch(new List<RamDirectBatchRequestItem>
            {
                new RamDirectBatchRequestItem { Key = "k1", Uid = 1001, DbIndex = 0, SectionGroup = "PlayerAttributeSections", Name = "finishing", Value = "20", Mode = "set" },
                new RamDirectBatchRequestItem { Key = "k2", Uid = 1001, DbIndex = 0, SectionGroup = "PlayerAttributeSections", Name = "player_ca", Value = "190", Mode = "set" }
            });
            Equal(0, corruptBatch.Applied, "ExecuteDirectBatch refused both corrupt raw writes (0 applied)");
            Equal(2, corruptBatch.FallbackNeeded, "ExecuteDirectBatch routed both corrupt raw writes to FallbackNeeded");
            Equal(0xC8, (int)mem.ReadByte(new IntPtr(apFullObj + RamFieldRegistry.ActualPlayerAttrBaseOffset + 17)), "Corrupt finishing byte left untouched at 0xC8");
            Equal(28000, (int)mem.ReadInt16(new IntPtr(apFullObj + 0x264)), "Corrupt CA int16 left untouched at 28000");

            // Restore valid raw values -> ExecuteDirectBatch writes cleanly!
            engine.ResetCircuitAndQuarantine();
            mem.WriteByte(new IntPtr(apFullObj + RamFieldRegistry.ActualPlayerAttrBaseOffset + 17), 75); // display 15
            mem.WriteInt16(new IntPtr(apFullObj + 0x264), 140);
            var cleanBatch = engine.ExecuteDirectBatch(new List<RamDirectBatchRequestItem>
            {
                new RamDirectBatchRequestItem { Key = "k1", Uid = 1001, DbIndex = 0, SectionGroup = "PlayerAttributeSections", Name = "finishing", Value = "19", Mode = "set" },
                new RamDirectBatchRequestItem { Key = "k2", Uid = 1001, DbIndex = 0, SectionGroup = "PlayerAttributeSections", Name = "player_ca", Value = "185", Mode = "set" }
            });
            Equal(2, cleanBatch.Applied, "ExecuteDirectBatch applied both valid raw writes cleanly");
            Equal(95, (int)mem.ReadByte(new IntPtr(apFullObj + RamFieldRegistry.ActualPlayerAttrBaseOffset + 17)), "Valid finishing updated to scaled 95 (19)");
            Equal(185, (int)mem.ReadInt16(new IntPtr(apFullObj + 0x264)), "Valid CA updated to 185");
        }

        private static void TestPhase2ExtendedOffsetsStandsDualNationAndClubTeams()
        {
            // 1. Verify critical bug fixes: Nation.state_of_development (+0x1EC EntityDirect, 1..3) & game_importance (1..4)
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "state_of_development", out var fSod), "Resolve state_of_development");
            Equal(ExtendedRamFieldTarget.EntityDirect, fSod.Target, "state_of_development lives directly on NATION (NOT NTC)");
            Equal(0x1EC, fSod.Offset, "state_of_development offset == 0x1EC");
            Equal(1, fSod.MinValue, "state_of_development min == 1");
            Equal(3, fSod.MaxValue, "state_of_development max == 3");

            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "game_importance", out var fGi), "Resolve game_importance");
            Equal(ExtendedRamFieldTarget.NationContainerPtr, fGi.Target, "game_importance lives on Men's NTC");
            Equal(0x87D, fGi.Offset, "game_importance offset == 0x87D");
            Equal(1, fGi.MinValue, "game_importance min == 1 (0 is invalid in FM27)");
            Equal(4, fGi.MaxValue, "game_importance max == 4");

            // 2. Verify Nation Direct + Women's NTC + Club Extended + Stadium Pitch specs
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "population", out var fPop) && fPop.ReadOnly && fPop.Offset == 0x1E4, "Nation population is ReadOnly at +0x1E4");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "no_dual_nationality", out var fNdn) && fNdn.Offset == 0x1E9 && fNdn.BitMask == 0x02, "Nation no_dual_nationality at +0x1E9 bit 0x02");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "women_youth_rating", out var fWyr) && fWyr.Target == ExtendedRamFieldTarget.NationWomenContainerPtr && fWyr.Offset == 0x86C, "Women youth_rating on NationWomenContainerPtr +0x86C");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "women_fifa_ranking_points", out var fWfp) && fWfp.ValueType == ExtendedRamValueType.Float32 && fWfp.Offset == 0x274, "Women FIFA points Float32 at +0x274");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Nation, "women_avg_attendance", out var fWat) && fWat.Target == ExtendedRamFieldTarget.NationWomenAttendancePtr && fWat.Offset == 0x68, "Women avg_attendance on NationWomenAttendancePtr +0x68");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Club, "avg_ticket_price", out var fAtp) && fAtp.ValueType == ExtendedRamValueType.Float32 && fAtp.Offset == 0x10, "Club avg_ticket_price Float32 at +0x10");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Club, "youth_importance", out var fCyi) && fCyi.Target == ExtendedRamFieldTarget.ClubExtraPtr && fCyi.Offset == 0x126, "Club youth_importance at CLUB_EXTRA +0x126");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Club, "in_administration", out var fAdm) && fAdm.BitMask == 0x02 && fAdm.Offset == 0x33, "Club in_administration bit 0x02 at CLUB_FINANCE +0x33");
            Check(ExtendedRamFieldRegistry.TryResolveField(ExtendedRamEntityKind.Stadium, "pitch_length", out var fPl) && fPl.Offset == 0x98 && fPl.MinValue == 900 && fPl.MaxValue == 1200, "Stadium pitch_length decimeters 900..1200");
            Check(ExtendedRamFieldRegistry.IsLivePreValueSaneForWrite(fPl, -10), "Stadium pitch_length accepts -10 unset sentinel");
            Check(!ExtendedRamFieldRegistry.IsLivePreValueSaneForWrite(fPl, 25000), "Stadium pitch_length rejects garbage 25000");

            // 3. Float32CodecHelper tests
            int bits = Float32CodecHelper.FloatToInt32Bits(1742.55f);
            float roundtrip = Float32CodecHelper.Int32BitsToFloat(bits);
            Check(Math.Abs(roundtrip - 1742.55f) < 0.001f, "Float32 Int32 bit roundtrip accurate");
            Check(Float32CodecHelper.TryParseStrictFloat("1,742.55", out float parsedF) && Math.Abs(parsedF - 1742.55f) < 0.001f, "Float32 parser handles comma and decimal");
            Check(!Float32CodecHelper.TryParseStrictFloat("NaN", out _), "Float32 parser rejects NaN");
            Check(!Float32CodecHelper.IsLiveFloatPreValueSaneForWrite(fWfp, float.NaN), "Float32 sanity rejects NaN");
            Check(!Float32CodecHelper.IsLiveFloatPreValueSaneForWrite(fWfp, float.PositiveInfinity), "Float32 sanity rejects Infinity");
            Check(!Float32CodecHelper.IsLiveFloatPreValueSaneForWrite(fWfp, 999999f), "Float32 sanity rejects out-of-domain 999999");
            Check(Float32CodecHelper.IsLiveFloatPreValueSaneForWrite(fWfp, 1825.4f), "Float32 sanity accepts valid FIFA points");

            // 4. StadiumStandHelper bitmask preservation & inverted NotInUse semantics
            Check(StadiumStandHelper.TryResolveStandIndex("north", out int idxN) && idxN == 0, "Stand 'north' -> 0");
            Check(StadiumStandHelper.TryResolveStandIndex("nw", out int idxNw) && idxNw == 7, "Stand 'nw' -> 7");
            Check(!StadiumStandHelper.TryResolveStandIndex("bogus", out _), "Stand 'bogus' rejected");
            // Existing flags: RoofSupports(0x20) + NotInUse(0x04) + Exists(0x01) = 0x25; setting capacity=12000, Roof=true, Seats=true, Tunnel=true
            byte patched = StadiumStandHelper.ApplyStandFlagPatch(0x25, hasRoof: true, isSeated: true, hasTunnel: true, newCapacity: 12000);
            Equal((byte)0x3B, patched, "Stand flag patch sets Roof(0x10)|Seats(0x02)|Tunnel(0x08)|Exists(0x01), clears NotInUse(0x04), preserves RoofSupports(0x20)");
            Check(StadiumStandHelper.IsStandPreValueSane(25000, 18), "Stand sanity accepts valid capacity/condition");
            Check(!StadiumStandHelper.IsStandPreValueSane(-50, 18), "Stand sanity rejects negative capacity");
            Check(!StadiumStandHelper.IsStandPreValueSane(999999, 18), "Stand sanity rejects garbage capacity");

            // 5. ClubTeamRamHelper + IsNewgen + release_on_free + ScoutFilterHelper Newgen
            Check(ClubTeamRamHelper.IsPersonNewgenFlags(0x08), "Person flags bit 3 (0x08) detects newgen");
            Check(!ClubTeamRamHelper.IsPersonNewgenFlags(0x07), "Person flags without bit 3 is not newgen");
            Check(ClubTeamRamHelper.TryValidateClubTeamAction("destroy_all", out var actD) && actD == "destroy_all", "Validate destroy_all action");
            Check(ClubTeamRamHelper.TryValidateClubTeamAction("max_tactics", out var actMt) && actMt == "max_tactics", "Validate max_tactics action");
            Check(ClubTeamRamHelper.TryValidateClubTeamAction("max_cohesion", out var actMc) && actMc == "max_cohesion", "Validate max_cohesion action");
            Check(!ClubTeamRamHelper.TryValidateClubTeamAction("drop_table", out _), "Reject unknown club team action");
            Check(NativeActionsHelper.TryValidateTransferOp("release_on_free", out var relOp) && relOp == "release_on_free", "NativeActionsHelper validates release_on_free");

            var ngOnly = new ScoutFilterCriteria { Newgen = "only" };
            var ngExcl = new ScoutFilterCriteria { Newgen = "exclude" };
            Check(ScoutFilterHelper.MatchesPersonExtended(ngOnly, 0, 1, "Newgen Kid", 120, 175, 17, "ST", "England", "England", true, false, false, false, false, 1000, 12, 12, 14, 6, isNewgen: true), "Scout Newgen=only accepts newgen");
            Check(!ScoutFilterHelper.MatchesPersonExtended(ngOnly, 0, 2, "Real Star", 170, 180, 25, "ST", "England", "England", true, false, false, false, false, 1000, 12, 12, 14, 6, isNewgen: false), "Scout Newgen=only rejects real player");
            Check(ScoutFilterHelper.MatchesPersonExtended(ngExcl, 0, 2, "Real Star", 170, 180, 25, "ST", "England", "England", true, false, false, false, false, 1000, 12, 12, 14, 6, isNewgen: false), "Scout Newgen=exclude accepts real player");
            Check(!ScoutFilterHelper.MatchesPersonExtended(ngExcl, 0, 1, "Newgen Kid", 120, 175, 17, "ST", "England", "England", true, false, false, false, false, 1000, 12, 12, 14, 6, isNewgen: true), "Scout Newgen=exclude rejects newgen");

            // 6. Synthetic RAM end-to-end: Dual Nation (Men+Women), Float32, ReadOnly population, Stadium 8 Stands (populated + NULL guard)
            var mem = new SyntheticRamAccessor();
            long modBase = 0x180000000L;
            mem.Allocate(modBase, 0x20000, readOnly: true);
            long heap = 0x200000000L;
            mem.Allocate(heap, 0x40000, readOnly: false);
            var layout = new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)modBase,
                SizeOfImage = 0x20000,
                DatabaseInstanceRva = 0x1000,
                NationTableOffset = 0x20,
                NationTableVecOffset = 0x10,
                NationDbTableVtableRva = 0x2100,
                NationTypeDescRva = 0x3100,
                NationalTeamContainerTypeDescRva = 0x3150,
                StadiumTableOffset = 0x28,
                StadiumTableVecOffset = 0x10,
                StadiumDbTableVtableRva = 0x2200,
                StadiumTypeDescRva = 0x3200
            };

            long dbInst = modBase + layout.DatabaseInstanceRva;
            long natTable = heap + 0x1000, natVec = heap + 0x1100, natArr = heap + 0x1200;
            long natAddr = heap + 0x2000, menNtc = heap + 0x3000, womenNtc = heap + 0x4000, menAtt = heap + 0x4A00, womenAtt = heap + 0x4B00;
            long stadTable = heap + 0x5000, stadVec = heap + 0x5100, stadArr = heap + 0x5200;
            long stadAddr = heap + 0x6000, stadNoSides = heap + 0x6400, sideList = heap + 0x6800;

            mem.PutInt64(new IntPtr(dbInst + layout.NationTableOffset), natTable);
            mem.PutInt64(new IntPtr(natTable), modBase + layout.NationDbTableVtableRva);
            mem.PutInt64(new IntPtr(natTable + layout.NationTableVecOffset), natVec);
            mem.PutInt64(new IntPtr(natVec), natArr);
            mem.PutInt64(new IntPtr(natVec + 8), natArr + 8);
            mem.PutInt64(new IntPtr(natArr), natAddr);

            // Nation RTTI + Direct fields
            long natVt = modBase + 0x5000, natCol = modBase + 0x5100;
            mem.PutInt32(new IntPtr(natCol + 0), 1);
            mem.PutInt32(new IntPtr(natCol + 12), (int)layout.NationTypeDescRva);
            mem.PutInt64(new IntPtr(natVt - 8), natCol);
            mem.PutInt64(new IntPtr(natAddr), natVt);
            mem.PutInt32(new IntPtr(natAddr + 0x08), 0);
            mem.PutInt32(new IntPtr(natAddr + 0x0C), 765);
            mem.PutInt32(new IntPtr(natAddr + 0x1E4), 56000000); // population RO
            mem.WriteByte(new IntPtr(natAddr + 0x1E9), 0x01); // bit 0 set, bit 1 (no_dual) clear
            mem.WriteByte(new IntPtr(natAddr + 0x1EB), 2); // Continuous
            mem.WriteByte(new IntPtr(natAddr + 0x1EC), 1); // Developed
            mem.WriteByte(new IntPtr(natAddr + 0x1ED), 5); // 5 years
            mem.WriteByte(new IntPtr(natAddr + 0x1F0), 18); // economic factor
            mem.PutInt64(new IntPtr(natAddr + 0x108), menNtc);
            mem.PutInt64(new IntPtr(natAddr + 0x110), womenNtc);

            // NTC RTTI shared by Men & Women
            long ntcVt = modBase + 0x5200, ntcCol = modBase + 0x5300;
            mem.PutInt32(new IntPtr(ntcCol + 0), 1);
            mem.PutInt32(new IntPtr(ntcCol + 12), (int)layout.NationalTeamContainerTypeDescRva);
            mem.PutInt64(new IntPtr(ntcVt - 8), ntcCol);
            foreach (var ntc in new[] { menNtc, womenNtc })
            {
                mem.PutInt64(new IntPtr(ntc), ntcVt);
                mem.PutInt32(new IntPtr(ntc + 0x274), Float32CodecHelper.FloatToInt32Bits(1810.25f));
                mem.WriteInt16(new IntPtr(ntc + 0x86C), 140);
                mem.WriteByte(new IntPtr(ntc + 0x87D), 1);
                mem.WriteByte(new IntPtr(ntc + 0x883), 16);
                mem.WriteByte(new IntPtr(ntc + 0x884), 21);
                mem.WriteByte(new IntPtr(ntc + 0x885), 10);
                mem.WriteByte(new IntPtr(ntc + 0x886), 8);
                mem.WriteByte(new IntPtr(ntc + 0x89F), 0); // ensure 0x8A0 readable
            }
            mem.PutInt64(new IntPtr(menNtc + 0xB0), menAtt);
            mem.PutInt64(new IntPtr(womenNtc + 0xB0), womenAtt);
            mem.PutInt32(new IntPtr(menAtt + 0x68), 65000);
            mem.PutInt32(new IntPtr(menAtt + 0x6C), 40000);
            mem.PutInt32(new IntPtr(menAtt + 0x70), 90000);
            mem.PutInt32(new IntPtr(womenAtt + 0x68), 32000);
            mem.PutInt32(new IntPtr(womenAtt + 0x6C), 15000);
            mem.PutInt32(new IntPtr(womenAtt + 0x70), 80000);

            // Stadium table with 2 stadiums: idx 0 (populated sideList) & idx 1 (NULL sideList)
            mem.PutInt64(new IntPtr(dbInst + layout.StadiumTableOffset), stadTable);
            mem.PutInt64(new IntPtr(stadTable), modBase + layout.StadiumDbTableVtableRva);
            mem.PutInt64(new IntPtr(stadTable + layout.StadiumTableVecOffset), stadVec);
            mem.PutInt64(new IntPtr(stadVec), stadArr);
            mem.PutInt64(new IntPtr(stadVec + 8), stadArr + 16);
            mem.PutInt64(new IntPtr(stadArr), stadAddr);
            mem.PutInt64(new IntPtr(stadArr + 8), stadNoSides);

            long stadVt = modBase + 0x5400, stadCol = modBase + 0x5500;
            mem.PutInt32(new IntPtr(stadCol + 0), 1);
            mem.PutInt32(new IntPtr(stadCol + 12), (int)layout.StadiumTypeDescRva);
            mem.PutInt64(new IntPtr(stadVt - 8), stadCol);

            mem.PutInt64(new IntPtr(stadAddr), stadVt);
            mem.PutInt32(new IntPtr(stadAddr + 0x08), 0);
            mem.PutInt32(new IntPtr(stadAddr + 0x0C), 900);
            mem.PutInt64(new IntPtr(stadAddr + 0x20), sideList);
            mem.PutInt32(new IntPtr(stadAddr + 0x7C), 74000);
            mem.PutInt32(new IntPtr(stadAddr + 0x80), 74000);
            mem.WriteInt16(new IntPtr(stadAddr + 0x98), 1050);
            mem.WriteInt16(new IntPtr(stadAddr + 0x9A), 680);
            mem.WriteInt16(new IntPtr(stadAddr + 0x9C), -10); // unset intl_length sentinel
            mem.WriteInt16(new IntPtr(stadAddr + 0xA8), 185);
            mem.WriteByte(new IntPtr(stadAddr + 0xAA), 3);
            mem.WriteByte(new IntPtr(stadAddr + 0xBF), 0);
            for (int si = 0; si < 8; si++)
            {
                long e = sideList + si * 8L;
                mem.PutInt32(new IntPtr(e + 0x00), si % 2 == 0 ? 15000 : 3500);
                mem.WriteInt16(new IntPtr(e + 0x04), 1995);
                mem.WriteByte(new IntPtr(e + 0x06), 18);
                mem.WriteByte(new IntPtr(e + 0x07), (byte)(StadiumStandHelper.FlagExists | StadiumStandHelper.FlagSeats | StadiumStandHelper.FlagRoof));
            }
            mem.PutInt32(new IntPtr(sideList + 0x40), 1); // populated flag

            mem.PutInt64(new IntPtr(stadNoSides), stadVt);
            mem.PutInt32(new IntPtr(stadNoSides + 0x08), 1);
            mem.PutInt32(new IntPtr(stadNoSides + 0x0C), 901);
            mem.PutInt64(new IntPtr(stadNoSides + 0x20), 0L); // NULL sideList!
            mem.WriteByte(new IntPtr(stadNoSides + 0xBF), 0);

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(modBase), layout);

            // Execute Nation dual write + ReadOnly population guard + Float32 write
            var natDual = engine.ExecuteExtendedEntityBatch(ExtendedRamEntityKind.Nation, new List<ExtendedRamBatchRequestItem>
            {
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "population", Value = "999", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "state_of_development", Value = "2", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "no_dual_nationality", Value = "1", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "women_youth_rating", Value = "195", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "women_fifa_ranking_points", Value = "2025.75", Mode = "set" },
                new ExtendedRamBatchRequestItem { Uid = 765, Field = "women_avg_attendance", Value = "48000", Mode = "set" }
            }, false);
            Equal(5, natDual.Applied, "Nation dual RAM batch applied 5 writable fields");
            Equal(1, natDual.FallbackNeeded, "Nation ReadOnly population write rejected cleanly");
            Equal(56000000, mem.ReadInt32(new IntPtr(natAddr + 0x1E4)), "ReadOnly population left 100% untouched");
            Equal(2, (int)mem.ReadByte(new IntPtr(natAddr + 0x1EC)), "state_of_development written to NATION + 0x1EC");
            Equal((byte)0x03, mem.ReadByte(new IntPtr(natAddr + 0x1E9)), "no_dual_nationality set bit 1 preserving bit 0");
            Equal(195, (int)mem.ReadInt16(new IntPtr(womenNtc + 0x86C)), "women_youth_rating written to *(NATION+0x110)+0x86C");
            Equal(140, (int)mem.ReadInt16(new IntPtr(menNtc + 0x86C)), "Men's youth_rating left untouched by Women's write");
            Check(Math.Abs(Float32CodecHelper.Int32BitsToFloat(mem.ReadInt32(new IntPtr(womenNtc + 0x274))) - 2025.75f) < 0.01f, "women_fifa_ranking_points Float32 written accurately");
            Equal(48000, mem.ReadInt32(new IntPtr(womenAtt + 0x68)), "women_avg_attendance written to *(womenNtc+0xB0)+0x68");

            // Stadium 8 Stands Detail + Write + NULL sideList safety
            var stadDetail = engine.ReadStadiumDetail(900, 0);
            Check(stadDetail.Ok && stadDetail.HasStandsData && stadDetail.Stands.Count == 8, "ReadStadiumDetail reads 8 populated stands");
            Equal(15000, stadDetail.Stands[0].Capacity, "North stand capacity == 15000");
            Check(stadDetail.Stands[0].HasRoof && stadDetail.Stands[0].IsSeated && stadDetail.Stands[0].InUse, "North stand R/S/InUse flags accurate");

            Check(engine.WriteStadiumStands(900, 0, new List<StadiumStandUpdate>
            {
                new StadiumStandUpdate { Index = 0, Capacity = 25000, HasRoof = true, IsSeated = true, HasTunnel = true }
            }, syncTotalCapacity: true, readOnlyMode: false, out int stApplied, out _, out string stErr) && stApplied == 1,
                "WriteStadiumStands writes stand capacity & tunnel bit cleanly", stErr);
            Equal(25000, mem.ReadInt32(new IntPtr(sideList + 0x00)), "Stand 0 capacity updated to 25000");
            Check((mem.ReadByte(new IntPtr(sideList + 0x07)) & StadiumStandHelper.FlagTunnel) != 0, "Stand 0 tunnel flag set");
            Equal(84000, mem.ReadInt32(new IntPtr(stadAddr + 0x7C)), "syncTotalCapacity updated stadium total capacity to 84000");

            // NULL sideList stadium: ReadStadiumDetail gracefully returns HasStandsData=false, WriteStadiumStands REFUSES without crash!
            var nullStad = engine.ReadStadiumDetail(901, 1);
            Check(nullStad.Ok && !nullStad.HasStandsData && nullStad.Stands.Count == 8 && !nullStad.Stands[0].Editable, "NULL sideList stadium returns read-only fallback stands");
            Check(!engine.WriteStadiumStands(901, 1, new List<StadiumStandUpdate> { new StadiumStandUpdate { Index = 0, Capacity = 5000 } }, false, false, out _, out _, out string nullErr)
                && nullErr == "stadium_stands_not_allocated", "WriteStadiumStands refuses NULL sideList without allocating");

            // MSVC x64 virtual-base resolution for TEAM.m_players (ACTUAL_PLAYER +0x2B0 & ACTUAL_PLAYER_AND_NON_PLAYER +0x3A8)
            long teamHeap = 0x300000000L;
            mem.Allocate(teamHeap, 0x40000, readOnly: false);
            long pVecArr = teamHeap + 0x0000;
            long fullAp = teamHeap + 0x10000;
            long personAp = fullAp + 0x2B0;
            long vbAp = teamHeap + 0x15000;
            long fullPnp = teamHeap + 0x20000;
            long personPnp = fullPnp + 0x3A8;
            long vbPnp = teamHeap + 0x25000;
            long directPerson = teamHeap + 0x30000;

            mem.PutInt64(new IntPtr(pVecArr + 0), personAp);
            mem.PutInt64(new IntPtr(pVecArr + 8), personPnp);
            mem.PutInt64(new IntPtr(pVecArr + 16), directPerson);

            // ACTUAL_PLAYER fullObj: vbtable at +0x08, vDelta = 0x2A8 -> 0x08 + 0x2A8 = 0x2B0
            mem.PutInt64(new IntPtr(fullAp + 0), 0x7FFA11112222L);
            mem.PutInt64(new IntPtr(fullAp + 8), vbAp);
            mem.PutInt32(new IntPtr(vbAp + 0), -8);
            mem.PutInt32(new IntPtr(vbAp + 4), 0x2A8);
            mem.PutInt32(new IntPtr(vbAp + 8), 0x280);
            mem.PutInt32(new IntPtr(personAp + 0x08), 0);
            mem.PutInt32(new IntPtr(personAp + 0x0C), 43124203);
            mem.WriteByte(new IntPtr(personAp + 0x1F), 0);

            // ACTUAL_PLAYER_AND_NON_PLAYER fullObj: vbtable at +0x08, vDelta = 0x3A0 -> 0x08 + 0x3A0 = 0x3A8
            mem.PutInt64(new IntPtr(fullPnp + 0), 0x7FFA33334444L);
            mem.PutInt64(new IntPtr(fullPnp + 8), vbPnp);
            mem.PutInt32(new IntPtr(vbPnp + 0), -8);
            mem.PutInt32(new IntPtr(vbPnp + 4), 0x3A0);
            mem.PutInt32(new IntPtr(vbPnp + 8), 0x378);
            mem.PutInt32(new IntPtr(personPnp + 0x08), 1);
            mem.PutInt32(new IntPtr(personPnp + 0x0C), 2002087937);
            mem.WriteByte(new IntPtr(personPnp + 0x1F), 0);

            // Direct PERSON* entry
            mem.PutInt32(new IntPtr(directPerson + 0x08), 2);
            mem.PutInt32(new IntPtr(directPerson + 0x0C), 777001);
            mem.WriteByte(new IntPtr(directPerson + 0x1F), 0);

            Check(engine.TryResolveTeamPlayerPointer(new IntPtr(fullAp), new IntPtr(pVecArr), 3, out IntPtr rP1, out int rDb1, out long rUid1)
                && rP1 == new IntPtr(personAp) && rDb1 == 0 && rUid1 == 43124203,
                "TryResolveTeamPlayerPointer resolves ACTUAL_PLAYER virtual base (+0x2B0)");
            Check(engine.TryResolveTeamPlayerPointer(new IntPtr(fullPnp), new IntPtr(pVecArr), 3, out IntPtr rP2, out int rDb2, out long rUid2)
                && rP2 == new IntPtr(personPnp) && rDb2 == 1 && rUid2 == 2002087937,
                "TryResolveTeamPlayerPointer resolves ACTUAL_PLAYER_AND_NON_PLAYER virtual base (+0x3A8)");
            Check(engine.TryResolveTeamPlayerPointer(new IntPtr(directPerson), new IntPtr(pVecArr), 3, out IntPtr rP3, out int rDb3, out long rUid3)
                && rP3 == new IntPtr(directPerson) && rDb3 == 2 && rUid3 == 777001,
                "TryResolveTeamPlayerPointer resolves direct PERSON* fast path");
            Check(!engine.TryResolveTeamPlayerPointer(new IntPtr(0x599000), new IntPtr(pVecArr), 3, out _, out _, out _),
                "TryResolveTeamPlayerPointer rejects unreadable/garbage pointer safely");

            // Verified FM27 teamType categories & Vietnamese team name refinement
            Equal("u21", ClubTeamRamHelper.TeamTypeToCategory(10, false), "FM27 teamType 10 -> u21");
            Equal("u19", ClubTeamRamHelper.TeamTypeToCategory(12, false), "FM27 teamType 12 -> u19");
            Equal("u21", ClubTeamRamHelper.RefineCategoryFromTeamName("other", "Đội hình U21", false), "RefineCategory maps 'Đội hình U21' -> u21");
            Equal("u19", ClubTeamRamHelper.RefineCategoryFromTeamName("other", "Đội hình U18", false), "RefineCategory maps 'Đội hình U18' -> u19");
            Equal("women", ClubTeamRamHelper.RefineCategoryFromTeamName("u21", "Đội hình U21", true), "Women's club always stays 'women'");
        }

        private static void TestTableRowVerificationAndLanguageBucket()
        {
            // 1. Direct search bucket for Language (search.Languages from FM27 VTA)
            Check(DbTableTypeHelper.TryGetDirectSearchBucketProp((int)FM.UI.DatabaseTableType.Language, out string langBucket)
                && langBucket == "Languages",
                "DatabaseTableType.Language maps to direct search bucket 'Languages'");

            // 2. NeedsTableHandleRefresh detects stale write, disposed/mismatched scope, and multi-tab g_Editor switch
            Check(!TableOpHelper.NeedsTableHandleRefresh(false, false, false, 42, 42),
                "Active, clean table handle needs no refresh");
            Check(TableOpHelper.NeedsTableHandleRefresh(true, false, false, 42, 42),
                "NeedsWriteRefresh triggers table handle refresh");
            Check(TableOpHelper.NeedsTableHandleRefresh(false, true, false, 42, 42),
                "Missing/disposed OwnerScope triggers table handle refresh");
            Check(TableOpHelper.NeedsTableHandleRefresh(false, false, true, 42, 42),
                "Mismatched OwnerScope (CommitScope after leaf edit) triggers table handle refresh");
            Check(TableOpHelper.NeedsTableHandleRefresh(false, false, false, 42, 99),
                "Inactive g_Editor session (multi-tab switch) triggers table handle refresh");
            Check(TableOpHelper.NeedsTableHandleRefresh(false, false, false, 0, 0),
                "Invalid sessionId triggers table handle refresh");

            // 3. EvaluateTableRowMutationOutcome prevents false-positive ok:true when FM27 ignores/rejects mutation
            Check(TableOpHelper.EvaluateTableRowMutationOutcome("add_record", 1, 2, true, out string err1) && err1 == null,
                "add_record succeeds when row count increases (1 -> 2)");
            Check(!TableOpHelper.EvaluateTableRowMutationOutcome("add_record", 1, 1, true, out string err2) && !string.IsNullOrEmpty(err2),
                "add_record fails honestly when row count stays unchanged (1 -> 1)");
            Check(!TableOpHelper.EvaluateTableRowMutationOutcome("add_record", 1, 2, false, out string err3) && !string.IsNullOrEmpty(err3),
                "add_record fails when DatabaseRecordSearchIsValid == false");
            Check(TableOpHelper.EvaluateTableRowMutationOutcome("add", 0, 1, null, out _),
                "add succeeds when row count increases (0 -> 1)");
            Check(!TableOpHelper.EvaluateTableRowMutationOutcome("add", 1, 1, null, out _),
                "add fails when row count does not increase");
            Check(TableOpHelper.EvaluateTableRowMutationOutcome("duplicate", 1, 2, null, out _),
                "duplicate succeeds when row count increases");
            Check(!TableOpHelper.EvaluateTableRowMutationOutcome("duplicate", 1, 1, null, out _),
                "duplicate fails when row count does not increase");
            Check(TableOpHelper.EvaluateTableRowMutationOutcome("delete", 2, 1, null, out _),
                "delete succeeds when row count decreases");
            Check(!TableOpHelper.EvaluateTableRowMutationOutcome("delete", 2, 2, null, out _),
                "delete fails when row count stays unchanged");
            Check(TableOpHelper.EvaluateTableRowMutationOutcome("clear", 3, 0, null, out _),
                "clear succeeds when row count drops to 0");
            Check(!TableOpHelper.EvaluateTableRowMutationOutcome("clear", 3, 3, null, out _),
                "clear fails when rows remain after clear");
            Check(TableOpHelper.EvaluateTableRowMutationOutcome("move_up", 2, 2, null, out _),
                "move_up succeeds with unchanged row count");
            Check(TableOpHelper.EvaluateTableRowMutationOutcome("sort", 2, 2, null, out _),
                "sort succeeds with unchanged row count");

            // 4. IsTableDetailUnhydrated detects frame-0 empty row hydration bug
            Check(TableOpHelper.IsTableDetailUnhydrated(1, 0, 1),
                "Detects 1 unhydrated empty row");
            Check(!TableOpHelper.IsTableDetailUnhydrated(1, 1, 0),
                "Hydrated row is not flagged as unhydrated");
            Check(!TableOpHelper.IsTableDetailUnhydrated(0, 0, 0),
                "Empty table (0 rows) is not flagged as unhydrated");
        }

        private static void TestLanguageRamBulkContextualAndGuards()
        {
            // 1. ShouldFireDebouncedRamUiRefresh multi-tab guard
            Check(BridgeController.ShouldFireDebouncedRamUiRefresh(42, 42), "Active session fires debounced RAM UI refresh");
            Check(!BridgeController.ShouldFireDebouncedRamUiRefresh(42, 99), "Inactive background session skips debounced RAM UI refresh");
            Check(!BridgeController.ShouldFireDebouncedRamUiRefresh(0, 0), "Zero sessionId never fires debounced RAM UI refresh");
            Check(!BridgeController.ShouldFireDebouncedRamUiRefresh(-5, -5), "Negative sessionId never fires debounced RAM UI refresh");
            Check(!BridgeController.ShouldFireDebouncedRamUiRefresh(42, 0), "Invalidated activeEditorSessionId=0 suppresses debounced refresh");

            // 2. Contextual VTA search bucket resolution (move_club -> ClubsPlayerCanMoveTo, comp_team -> CompsTeamCanPlayIn)
            Check(DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Club, "move_club", out string moveBucket)
                && moveBucket == "ClubsPlayerCanMoveTo",
                "Club + move_club maps to ClubsPlayerCanMoveTo");
            Check(DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Club, "  MOVE_CLUB ", out string moveBucketTrim)
                && moveBucketTrim == "ClubsPlayerCanMoveTo",
                "Club + trimmed uppercase MOVE_CLUB maps to ClubsPlayerCanMoveTo");
            Check(DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Comp, "comp_team", out string compBucket)
                && compBucket == "CompsTeamCanPlayIn",
                "Comp + comp_team maps to CompsTeamCanPlayIn");
            Check(DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Comp, "COMP_TEAM", out string compBucketUp)
                && compBucketUp == "CompsTeamCanPlayIn",
                "Comp + uppercase COMP_TEAM maps to CompsTeamCanPlayIn");
            Check(!DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Comp, "move_club", out _),
                "Comp + move_club rejected");
            Check(!DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Club, "comp_team", out _),
                "Club + comp_team rejected");
            Check(!DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Person, "move_club", out _),
                "Person + move_club rejected");
            Check(!DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Club, "", out _),
                "Empty contextMode returns false");
            Check(!DbTableTypeHelper.TryGetContextualSearchBucketProp((int)FM.UI.DatabaseTableType.Club, "other_mode", out _),
                "Unknown contextMode returns false");

            // 3. Capabilities & read/write route classification
            Check(Plugin.BridgeCapabilities.Contains("ram_languages"), "Capabilities include ram_languages");
            Check(Plugin.BridgeCapabilities.Contains("bulk_add_language"), "Capabilities include bulk_add_language");
            Check(Plugin.BridgeCapabilities.Contains("contextual_db_search"), "Capabilities include contextual_db_search");
            Check(BridgeController.IsNativeReadEndpointPath("/api/ram/languages"), "Read gate covers /api/ram/languages");
            Check(BridgeController.IsNativeReadEndpointPath("/api/ram/person/languages"), "Read gate covers /api/ram/person/languages");
            Check(!BridgeController.IsNativeReadEndpointPath("/api/bulk/add-language"), "/api/bulk/add-language is NOT a native read endpoint");

            // 4. BulkAddLanguageHelper input parsing & validation
            Check(BulkAddLanguageHelper.TryParseBulkAddLanguageBody(
                "{\"refKeys\":\"p_1001_db_0, p_1002_db_1\",\"languageRefKey\":\"dbr_8_7\",\"proficiency\":8}",
                out var reqCsv, out string csvErr) && csvErr == null,
                "Parse bulk add-language with CSV refKeys");
            Equal(2, reqCsv.RefKeys.Count, "CSV refKeys count == 2");
            Equal("p_1001_db_0", reqCsv.RefKeys[0], "CSV refKeys[0]");
            Equal("p_1002_db_1", reqCsv.RefKeys[1], "CSV refKeys[1]");
            Equal("dbr_8_7", reqCsv.LanguageRefKey, "CSV languageRefKey");
            Equal(7, reqCsv.LanguageDbIndex, "CSV languageDbIndex parsed from dbr_8_7");
            Equal(8, reqCsv.Proficiency, "CSV proficiency == 8");

            Check(BulkAddLanguageHelper.TryParseBulkAddLanguageBody(
                "{\"refKeys\":[\"p_1001_db_0\",\"p_1002_db_1\",\"p_1001_db_0\"],\"languageDbIndex\":3}",
                out var reqArr, out string arrErr) && arrErr == null,
                "Parse bulk add-language with JSON array refKeys + languageDbIndex");
            Equal(2, reqArr.RefKeys.Count, "JSON array refKeys deduplicated to 2");
            Equal("dbr_8_3", reqArr.LanguageRefKey, "Auto-built languageRefKey from languageDbIndex");
            Equal(3, reqArr.LanguageDbIndex, "languageDbIndex == 3");
            Equal(10, reqArr.Proficiency, "Default proficiency == 10");

            Check(BulkAddLanguageHelper.TryParseBulkAddLanguageBody(
                "{\"refKeys\":[\"p_1\"],\"languageDbIndex\":0,\"proficiency\":99}",
                out var reqClampHi, out _) && reqClampHi.Proficiency == 10,
                "Proficiency 99 clamped to 10");
            Check(BulkAddLanguageHelper.TryParseBulkAddLanguageBody(
                "{\"refKeys\":[\"p_1\"],\"languageDbIndex\":0,\"proficiency\":-3}",
                out var reqClampLo, out _) && reqClampLo.Proficiency == 1,
                "Proficiency -3 clamped to 1");

            Check(!BulkAddLanguageHelper.TryParseBulkAddLanguageBody("{\"languageRefKey\":\"dbr_8_7\"}", out _, out _),
                "Reject missing refKeys");
            Check(!BulkAddLanguageHelper.TryParseBulkAddLanguageBody("{\"refKeys\":[\"p_1\"]}", out _, out _),
                "Reject missing languageRefKey and languageDbIndex");
            Check(!BulkAddLanguageHelper.TryParseBulkAddLanguageBody("{\"refKeys\":[\"p_1\"],\"languageRefKey\":\"dbr_3_7\"}", out _, out _),
                "Reject non-Language tableType refKey (Club=3)");
            Check(!BulkAddLanguageHelper.TryParseBulkAddLanguageBody("{\"refKeys\":[\"p_1\"],\"languageDbIndex\":-1}", out _, out _),
                "Reject negative languageDbIndex");
            Check(!BulkAddLanguageHelper.TryParseBulkAddLanguageBody("{\"refKeys\":[\"p_1\"],\"languageDbIndex\":1,\"proficiency\":\"abc\"}", out _, out _),
                "Reject non-integer proficiency");

            var overCapKeys = string.Join(",", Enumerable.Range(1, BulkAddLanguageHelper.MaxPersonsPerRequest + 1).Select(n => $"p_{n}"));
            Check(!BulkAddLanguageHelper.TryParseBulkAddLanguageBody($"{{\"refKeys\":\"{overCapKeys}\",\"languageDbIndex\":7}}", out _, out _),
                "Reject bulk add-language exceeding 40-person cap");

            Check(BulkAddLanguageHelper.TryParsePersonLanguagesQuery("p_1001_db_0,p_1002", null, "1003", out var qTargets, out string qErr) && qErr == null,
                "TryParsePersonLanguagesQuery parses combined refKeys + uids");
            Equal(3, qTargets.Count, "Query targets count == 3");
            Equal(1001L, qTargets[0].uid, "Target[0] uid");
            Equal(0, qTargets[0].dbIndex, "Target[0] dbIndex");
            Equal(1002L, qTargets[1].uid, "Target[1] uid");
            Equal(-1, qTargets[1].dbIndex, "Target[1] dbIndex == -1");
            Equal(1003L, qTargets[2].uid, "Target[2] uid from uids param");
            Check(!BulkAddLanguageHelper.TryParsePersonLanguagesQuery("", "", "", out _, out _),
                "TryParsePersonLanguagesQuery rejects empty query");

            // 5. Synthetic RAM memory tests for LanguageRamModule (strictly READ-ONLY)
            const long modBase = 0x180000000L;
            const long heap = 0x220000000L;
            var mem = new SyntheticRamAccessor();
            mem.Allocate(modBase, 0x10000, readOnly: true);
            mem.Allocate(heap, 0x30000, readOnly: false);

            var layout = new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)modBase,
                SizeOfImage = 0x10000,
                DatabaseInstanceRva = 0x2000,
                PersonTableOffset = 0x68,
                PersonTableVecOffset = 0x80,
                PersonDbTableVtableRva = 0x1000,
                PlayingDataVtableRva = 0x1100,
                ActualPlayerTypeDescRva = 0x3000,
                ActualNonPlayerTypeDescRva = 0x3010,
                HumanNonPlayerTypeDescRva = 0x3020,
                PlayerAndNonPlayerTypeDescRva = 0x3030,
                NationTableOffset = 0x28,
                NationTableVecOffset = 0x80,
                NationDbTableVtableRva = 0x1200,
                NationTypeDescRva = 0x3100,
                LanguageTableOffset = 0x50,
                LanguageTableIndexVecOffset = 0x60,
                LanguageTableVecOffset = 0x80,
                LanguageDbTableVtableRva = 0x1300,
                LanguageTypeDescRva = 0x3200
            };

            void PutSiCoreStr(long fieldSlotAddr, long bufBaseAddr, string val)
            {
                byte[] utf8 = System.Text.Encoding.UTF8.GetBytes(val);
                mem.PutInt32(new IntPtr(bufBaseAddr), 1);
                mem.PutInt32(new IntPtr(bufBaseAddr + 4), utf8.Length);
                for (int bi = 0; bi < utf8.Length; bi++)
                    mem.PutByteRaw(new IntPtr(bufBaseAddr + 8 + bi), utf8[bi]);
                mem.PutByteRaw(new IntPtr(bufBaseAddr + 8 + utf8.Length), 0);
                mem.PutInt64(new IntPtr(fieldSlotAddr), bufBaseAddr + 4);
            }

            // Wire RTTI COL + vtables for LANGUAGE, NATION, ACTUAL_PLAYER
            long langVt = modBase + 0x4500;
            long langCol = modBase + 0x4520;
            mem.PutInt32(new IntPtr(langCol + 0), 1);
            mem.PutInt32(new IntPtr(langCol + 12), (int)layout.LanguageTypeDescRva);
            mem.PutInt64(new IntPtr(langVt - 8), langCol);

            long natVt = modBase + 0x4600;
            long natCol = modBase + 0x4620;
            mem.PutInt32(new IntPtr(natCol + 0), 1);
            mem.PutInt32(new IntPtr(natCol + 12), (int)layout.NationTypeDescRva);
            mem.PutInt64(new IntPtr(natVt - 8), natCol);

            long personVt = modBase + 0x4700;
            long personCol = modBase + 0x4720;
            long vbTable = modBase + 0x4800;
            mem.PutInt32(new IntPtr(personCol + 0), 1);
            mem.PutInt32(new IntPtr(personCol + 4), 0x288);
            mem.PutInt32(new IntPtr(personCol + 12), (int)layout.ActualPlayerTypeDescRva);
            mem.PutInt64(new IntPtr(personVt - 8), personCol);
            mem.PutInt32(new IntPtr(vbTable + 8), 0x300 - 0x08);

            // Wire 3 LANGUAGE records: 0=English (uid=1000001), 1=Spanish (uid=1000002), 2=French (uid=1000003)
            long langTablePtr = heap + 0x0100;
            long langIdxArr = heap + 0x0300;
            long langUidVecObj = heap + 0x0400;
            long langUidArr = heap + 0x0500;
            long[] langRecAddrs = new[] { heap + 0x1000, heap + 0x1100, heap + 0x1200 };
            string[] langNames = new[] { "English", "Spanish", "French" };
            int[] langUids = new[] { 1000001, 1000002, 1000003 };

            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.LanguageTableOffset), langTablePtr);
            mem.PutInt64(new IntPtr(langTablePtr), modBase + layout.LanguageDbTableVtableRva);
            mem.PutInt64(new IntPtr(langTablePtr + layout.LanguageTableIndexVecOffset), langIdxArr);
            mem.PutInt64(new IntPtr(langTablePtr + layout.LanguageTableIndexVecOffset + 8), langIdxArr + 24);
            mem.PutInt64(new IntPtr(langTablePtr + layout.LanguageTableVecOffset), langUidVecObj);
            mem.PutInt64(new IntPtr(langUidVecObj), langUidArr);
            mem.PutInt64(new IntPtr(langUidVecObj + 8), langUidArr + 24);

            for (int li = 0; li < 3; li++)
            {
                mem.PutInt64(new IntPtr(langRecAddrs[li]), langVt);
                mem.PutInt32(new IntPtr(langRecAddrs[li] + 0x08), li);
                mem.PutInt32(new IntPtr(langRecAddrs[li] + 0x0C), langUids[li]);
                PutSiCoreStr(langRecAddrs[li] + 0x18, heap + 0x1800 + li * 0x80, langNames[li]);
                mem.PutInt64(new IntPtr(langIdxArr + li * 8), langRecAddrs[li]);
                mem.PutInt64(new IntPtr(langUidArr + li * 8), langRecAddrs[li]);
            }

            // Wire synthetic NATION (French fallback language at nation+0x48..+0x50)
            long natFrance = heap + 0x2000;
            long natFranceLangArr = heap + 0x2200;
            mem.PutInt64(new IntPtr(natFrance), natVt);
            mem.PutInt64(new IntPtr(natFrance + 0x48), natFranceLangArr);
            mem.PutInt64(new IntPtr(natFrance + 0x50), natFranceLangArr + 8);
            mem.PutInt64(new IntPtr(natFranceLangArr), langRecAddrs[2]); // French

            // Wire 3 synthetic ACTUAL_PLAYER records in PERSON table
            long personTablePtr = heap + 0x3000;
            long personVecObj = heap + 0x3200;
            long personArr = heap + 0x3300;
            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.PersonTableOffset), personTablePtr);
            mem.PutInt64(new IntPtr(personTablePtr), modBase + layout.PersonDbTableVtableRva);
            mem.PutInt64(new IntPtr(personTablePtr + layout.PersonTableVecOffset), personVecObj);
            mem.PutInt64(new IntPtr(personVecObj), personArr);
            mem.PutInt64(new IntPtr(personVecObj + 8), personArr + 24);

            long BuildPlayer(int dbIdx, int uid, long fullObjAddr)
            {
                long pSub = fullObjAddr + 0x288;
                long apSub = fullObjAddr + 0x300;
                mem.PutInt64(new IntPtr(fullObjAddr + 0x08), vbTable);
                mem.PutInt64(new IntPtr(fullObjAddr + 0x148), modBase + layout.PlayingDataVtableRva);
                mem.PutInt64(new IntPtr(pSub), personVt);
                mem.PutInt32(new IntPtr(pSub + 0x08), dbIdx);
                mem.PutInt32(new IntPtr(pSub + 0x0C), uid);
                mem.PutInt16Raw(new IntPtr(apSub + 0x60), 100);
                mem.PutInt16Raw(new IntPtr(apSub + 0x62), 1998);
                mem.PutInt16Raw(new IntPtr(apSub + 0x10C), 12);
                mem.PutInt64(new IntPtr(personArr + dbIdx * 8), pSub);
                return apSub;
            }

            // Person 0 (uid=1001): primary=English (0), +0xC8 vec = [Spanish(7), French(0xFF=cannotSpeak), English(6->dedup to 10), NULL ptr, unmapped bad ptr]
            long ap0 = BuildPlayer(0, 1001, heap + 0x5000);
            mem.PutByteRaw(new IntPtr(ap0 + 0x64), 0); // primary English
            long p0PlVec = heap + 0x6000;
            long p0Pl0 = heap + 0x6100; // Spanish prof=7
            long p0Pl1 = heap + 0x6120; // French prof=0xFF (cannotSpeak)
            long p0Pl2 = heap + 0x6140; // English prof=6 (duplicate of primary)
            mem.PutInt64(new IntPtr(p0Pl0 + 0x00), langRecAddrs[1]);
            mem.PutByteRaw(new IntPtr(p0Pl0 + 0x08), 7);
            mem.PutInt64(new IntPtr(p0Pl1 + 0x00), langRecAddrs[2]);
            mem.PutByteRaw(new IntPtr(p0Pl1 + 0x08), 0xFF);
            mem.PutInt64(new IntPtr(p0Pl2 + 0x00), langRecAddrs[0]);
            mem.PutByteRaw(new IntPtr(p0Pl2 + 0x08), 6);
            mem.PutInt64(new IntPtr(p0PlVec + 0), p0Pl0);
            mem.PutInt64(new IntPtr(p0PlVec + 8), p0Pl1);
            mem.PutInt64(new IntPtr(p0PlVec + 16), p0Pl2);
            mem.PutInt64(new IntPtr(p0PlVec + 24), 0L);              // NULL pointer test
            mem.PutInt64(new IntPtr(p0PlVec + 32), 0x7FFF00001234L); // Unreadable pointer test
            mem.PutInt64(new IntPtr(ap0 + 0xC8), p0PlVec);
            mem.PutInt64(new IntPtr(ap0 + 0xD0), p0PlVec + 40);

            // Person 1 (uid=1002): primary=0xFF -> falls back to Nation (France -> French), empty vector
            long ap1 = BuildPlayer(1, 1002, heap + 0x7000);
            mem.PutByteRaw(new IntPtr(ap1 + 0x64), 0xFF);
            mem.PutInt64(new IntPtr(ap1 + 0x40), natFrance);

            // Person 2 (uid=1003): primary=0xFF, no nation, +0xC8 vec = [Spanish(0xFF cannotSpeak)]
            long ap2 = BuildPlayer(2, 1003, heap + 0x9000);
            mem.PutByteRaw(new IntPtr(ap2 + 0x64), 0xFF);
            long p2PlVec = heap + 0xA000;
            long p2Pl0 = heap + 0xA100;
            mem.PutInt64(new IntPtr(p2Pl0 + 0x00), langRecAddrs[1]);
            mem.PutByteRaw(new IntPtr(p2Pl0 + 0x08), 0xFF);
            mem.PutInt64(new IntPtr(p2PlVec), p2Pl0);
            mem.PutInt64(new IntPtr(ap2 + 0xC8), p2PlVec);
            mem.PutInt64(new IntPtr(ap2 + 0xD0), p2PlVec + 8);

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(modBase), layout);
            int writeOpsBefore = mem.WriteOps;

            // Read full language table
            Check(engine.TryReadAllLanguagesRam(out var allLangs, out string langErr) && string.IsNullOrEmpty(langErr),
                "TryReadAllLanguagesRam succeeds on synthetic g_LANGUAGES_TABLE", langErr);
            Equal(3, allLangs.Count, "All languages count == 3");
            Equal("English", allLangs[0].Name, "Lang[0] == English");
            Equal("dbr_8_0", allLangs[0].RefKey, "Lang[0] refKey == dbr_8_0");
            Equal(1000001L, allLangs[0].Uid, "Lang[0] uid == 1000001");
            Equal("Spanish", allLangs[1].Name, "Lang[1] == Spanish");
            Equal("French", allLangs[2].Name, "Lang[2] == French");

            // Read Person 0 languages (dedup + cannotSpeak + bad pointer survival)
            Check(engine.TryReadPersonLanguagesRam(0, 1001, "p_1001_db_0", out var p0Snap, out string p0Err) && string.IsNullOrEmpty(p0Err),
                "TryReadPersonLanguagesRam succeeds for Person 0", p0Err);
            Equal(0, p0Snap.PrimaryLanguageIndex, "Person 0 primaryLanguageIndex == 0");
            Equal("English", p0Snap.PrimaryLanguageName, "Person 0 primaryLanguageName == English");
            Equal(3, p0Snap.Languages.Count, "Person 0 deduplicated languages count == 3 (null & bad ptr skipped)");
            Equal("English", p0Snap.Languages[0].Name, "Person 0 lang[0] is primary English");
            Equal(10, p0Snap.Languages[0].Proficiency, "Person 0 primary English deduplicated to proficiency 10");
            Equal(false, p0Snap.Languages[0].CannotSpeak, "Person 0 English cannotSpeak == false");
            Equal("Spanish", p0Snap.Languages[1].Name, "Person 0 lang[1] is Spanish");
            Equal(7, p0Snap.Languages[1].Proficiency, "Person 0 Spanish proficiency == 7");
            Equal(false, p0Snap.Languages[1].CannotSpeak, "Person 0 Spanish cannotSpeak == false");
            Equal("French", p0Snap.Languages[2].Name, "Person 0 lang[2] is French");
            Equal(0, p0Snap.Languages[2].Proficiency, "Person 0 French cannotSpeak proficiency == 0");
            Equal(true, p0Snap.Languages[2].CannotSpeak, "Person 0 French cannotSpeak == true (0xFF)");

            Check(BulkAddLanguageHelper.ShouldSkipAlreadySpoken(p0Snap, 0), "Person 0 already speaks English -> skip");
            Check(BulkAddLanguageHelper.ShouldSkipAlreadySpoken(p0Snap, 1), "Person 0 already speaks Spanish -> skip");
            Check(!BulkAddLanguageHelper.ShouldSkipAlreadySpoken(p0Snap, 1, 9), "Person 0 Spanish prof=7 < min=9 -> false");
            Check(!BulkAddLanguageHelper.ShouldSkipAlreadySpoken(p0Snap, 2), "Person 0 cannotSpeak French (0xFF) -> do NOT skip");

            // Read Person 1 languages (0xFF fallback to Nation -> French)
            Check(engine.TryReadPersonLanguagesRam(-1, 1002, "p_1002", out var p1Snap, out string p1Err) && string.IsNullOrEmpty(p1Err),
                "TryReadPersonLanguagesRam resolves Person 1 by UID with nation fallback", p1Err);
            Equal(2, p1Snap.PrimaryLanguageIndex, "Person 1 fallback primaryLanguageIndex == 2 (French)");
            Equal("French", p1Snap.PrimaryLanguageName, "Person 1 fallback primaryLanguageName == French");
            Equal(1, p1Snap.Languages.Count, "Person 1 languages count == 1");
            Equal(10, p1Snap.Languages[0].Proficiency, "Person 1 French fallback proficiency == 10");
            Check(BulkAddLanguageHelper.ShouldSkipAlreadySpoken(p1Snap, 2), "Person 1 already speaks fallback French -> skip");

            // Read Person 2 languages (0xFF with no nation + cannotSpeak Spanish)
            Check(engine.TryReadPersonLanguagesRam(2, 1003, "p_1003_db_2", out var p2Snap, out string p2Err) && string.IsNullOrEmpty(p2Err),
                "TryReadPersonLanguagesRam resolves Person 2 with no primary language", p2Err);
            Equal(-1, p2Snap.PrimaryLanguageIndex, "Person 2 primaryLanguageIndex == -1");
            Equal("", p2Snap.PrimaryLanguageName, "Person 2 primaryLanguageName == empty");
            Equal(1, p2Snap.Languages.Count, "Person 2 languages count == 1");
            Equal(true, p2Snap.Languages[0].CannotSpeak, "Person 2 Spanish cannotSpeak == true");
            Check(!BulkAddLanguageHelper.ShouldSkipAlreadySpoken(p2Snap, 1), "Person 2 cannotSpeak Spanish -> do NOT skip");

            // Batch reader + JSON schema serialization checks
            var batchTargets = new List<(string refKey, long uid, int dbIndex)>
            {
                ("p_1001_db_0", 1001, 0),
                ("p_1002", 1002, -1),
                ("p_999999", 999999, -1)
            };
            Check(engine.ReadPersonLanguagesBatch(batchTargets, out var batchItems, out _, out string bErr) && string.IsNullOrEmpty(bErr),
                "ReadPersonLanguagesBatch succeeds for mixed valid/invalid targets");
            Equal(3, batchItems.Count, "Batch items count == 3");
            Check(!string.IsNullOrEmpty(batchItems[2].Error), "Missing UID produces per-item error");

            string langsJson = BulkAddLanguageHelper.SerializeLanguagesListJson("ram", allLangs);
            Check(langsJson.Contains("\"ok\":true") && langsJson.Contains("\"source\":\"ram\"") && langsJson.Contains("\"refKey\":\"dbr_8_0\""),
                "SerializeLanguagesListJson matches expected schema");
            string personLangsJson = BulkAddLanguageHelper.SerializePersonLanguagesBatchJson(batchItems, 1);
            Check(personLangsJson.Contains("\"ok\":true") && personLangsJson.Contains("\"primaryLanguageName\":\"English\"") && personLangsJson.Contains("\"cannotSpeak\":true"),
                "SerializePersonLanguagesBatchJson matches expected schema");
            string bulkJson = BulkAddLanguageHelper.SerializeBulkAddLanguageJson(new BulkAddLanguageSummary
            {
                Ok = true,
                LanguageRefKey = "dbr_8_0",
                LanguageDbIndex = 0,
                Proficiency = 10,
                Total = 2,
                Added = 1,
                Skipped = 1,
                Failed = 0,
                Results = new List<BulkAddLanguageItemResult>
                {
                    new BulkAddLanguageItemResult { RefKey = "p_1001_db_0", Name = "", Status = "skipped", Reason = "skippedAlreadySpoken", Error = "" },
                    new BulkAddLanguageItemResult { RefKey = "p_1002_db_1", Name = "Jean", Status = "added", Reason = "", Error = "" }
                }
            });
            Check(bulkJson.Contains("\"ok\":true") && bulkJson.Contains("\"total\":2") && bulkJson.Contains("\"added\":1") && bulkJson.Contains("\"skipped\":1") && bulkJson.Contains("\"skippedAlreadySpoken\""),
                "SerializeBulkAddLanguageJson matches expected schema");

            // Confirm strictly READ-ONLY RAM operations (0 writes performed by engine)
            Equal(writeOpsBefore, mem.WriteOps, "Language RAM reader performed ZERO RAM writes");

            // Corrupted vtable safety check
            mem.PutInt64(new IntPtr(langTablePtr), modBase + 0x9999);
            engine.InvalidateLanguageCache();
            Check(!engine.TryReadAllLanguagesRam(out _, out string vtErr) && vtErr.StartsWith("language_table_vtable_mismatch", StringComparison.Ordinal),
                "Corrupted language table vtable fails safely without crash");
        }

        private static void TestRamPhase3InjuriesClubFinancesAndPersonIntel()
        {
            // 1. Route classification & date helper
            Check(BridgeController.IsNativeReadEndpointPath("/api/ram/injuries"), "Read gate covers /api/ram/injuries");
            Check(BridgeController.IsNativeReadEndpointPath("/api/ram/club/finances"), "Read gate covers /api/ram/club/finances");
            Check(BridgeController.IsNativeReadEndpointPath("/api/ram/person/intel"), "Read gate covers /api/ram/person/intel");

            Equal("2028-01-01", RamPhase3Helper.FormatGameDateIso(2028, 0), "GameDate day 0 -> Jan 1");
            Equal("2028-12-31", RamPhase3Helper.FormatGameDateIso(2028, 365), "GameDate leap-year day 365 -> Dec 31");
            Equal("2027-12-31", RamPhase3Helper.FormatGameDateIso(2027, 365), "GameDate non-leap day 365 clamped -> Dec 31");
            Equal("", RamPhase3Helper.FormatGameDateIso(0, 10), "GameDate year 0 -> empty");
            Equal("", RamPhase3Helper.FormatGameDateIso(2028, 500), "GameDate day 500 -> empty");

            // 2. Synthetic RAM environment for Phase 3 (strictly READ-ONLY)
            const long modBase = 0x180000000L;
            const long heap = 0x260000000L;
            var mem = new SyntheticRamAccessor();
            mem.Allocate(modBase, 0x10000, readOnly: true);
            mem.Allocate(heap, 0x60000, readOnly: false);

            var layout = new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)modBase,
                SizeOfImage = 0x10000,
                DatabaseInstanceRva = 0x2000,
                PersonTableOffset = 0x68,
                PersonTableVecOffset = 0x80,
                PersonDbTableVtableRva = 0x1000,
                PlayingDataVtableRva = 0x1100,
                ActualPlayerTypeDescRva = 0x3000,
                ActualNonPlayerTypeDescRva = 0x3010,
                HumanNonPlayerTypeDescRva = 0x3020,
                PlayerAndNonPlayerTypeDescRva = 0x3030,
                ClubTableOffset = 0x10,
                ClubTableVecOffset = 0x80,
                ClubDbTableVtableRva = 0x1180,
                ClubTypeDescRva = 0x3080,
                ClubFinanceTypeDescRva = 0x3090,
                NationTableOffset = 0x28,
                NationTableVecOffset = 0x80,
                NationDbTableVtableRva = 0x1200,
                NationTypeDescRva = 0x3100,
                LanguageTableOffset = 0x50,
                LanguageTableIndexVecOffset = 0x60,
                LanguageTableVecOffset = 0x80,
                LanguageDbTableVtableRva = 0x1300,
                LanguageTypeDescRva = 0x3200,
                InjuryTableOffset = 0x40,
                InjuryTableIndexVecOffset = 0x60,
                InjuryTableVecOffset = 0x80,
                InjuryDbTableVtableRva = 0x1400,
                InjuryTypeDescRva = 0x3300,
                ContractTypeDescRva = 0x3400,
                FullContractTypeDescRva = 0x3410,
                BasicContractTypeDescRva = 0x3420,
                LoanContractTypeDescRva = 0x3430
            };

            void PutSiCoreStr(long fieldSlotAddr, long bufBaseAddr, string val)
            {
                byte[] utf8 = System.Text.Encoding.UTF8.GetBytes(val);
                mem.PutInt32(new IntPtr(bufBaseAddr), 1);
                mem.PutInt32(new IntPtr(bufBaseAddr + 4), utf8.Length);
                for (int bi = 0; bi < utf8.Length; bi++)
                    mem.PutByteRaw(new IntPtr(bufBaseAddr + 8 + bi), utf8[bi]);
                mem.PutByteRaw(new IntPtr(bufBaseAddr + 8 + utf8.Length), 0);
                mem.PutInt64(new IntPtr(fieldSlotAddr), bufBaseAddr + 4);
            }

            long WireRttiVtable(long vtOff, long colOff, uint tdRva, int subObjOffset = 0)
            {
                long vt = modBase + vtOff;
                long col = modBase + colOff;
                mem.PutInt32(new IntPtr(col + 0), 1);
                mem.PutInt32(new IntPtr(col + 4), subObjOffset);
                mem.PutInt32(new IntPtr(col + 12), (int)tdRva);
                mem.PutInt64(new IntPtr(vt - 8), col);
                return vt;
            }

            long injVt = WireRttiVtable(0x4100, 0x4120, layout.InjuryTypeDescRva);
            long langVt = WireRttiVtable(0x4200, 0x4220, layout.LanguageTypeDescRva);
            long clubVt = WireRttiVtable(0x4300, 0x4320, layout.ClubTypeDescRva);
            long clubFinVt = WireRttiVtable(0x4400, 0x4420, layout.ClubFinanceTypeDescRva);
            long natVt = WireRttiVtable(0x4500, 0x4520, layout.NationTypeDescRva);
            long personVt = WireRttiVtable(0x4600, 0x4620, layout.ActualPlayerTypeDescRva, subObjOffset: 0x288);
            long fullConVt = WireRttiVtable(0x4700, 0x4720, layout.FullContractTypeDescRva);
            long loanConVt = WireRttiVtable(0x4800, 0x4820, layout.LoanContractTypeDescRva);
            long bogusVt = WireRttiVtable(0x4900, 0x4920, 0x9999U);

            long vbTable = modBase + 0x4A00;
            mem.PutInt32(new IntPtr(vbTable + 8), 0x300 - 0x08);

            // ---- A. Wire synthetic DATABASE_TABLE<INJURY> (3 slots: 0=Pulled Hamstring, 1=Deleted 0xFE, 2=Torn ACL, 3=Bad RTTI, 4=NULL) ----
            long injTablePtr = heap + 0x0100;
            long injIdxArr = heap + 0x0300;
            long injRec0 = heap + 0x0500;
            long injRec1 = heap + 0x0600;
            long injRec2 = heap + 0x0700;
            long injRecBad = heap + 0x0800;

            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.InjuryTableOffset), injTablePtr);
            mem.PutInt64(new IntPtr(injTablePtr), modBase + layout.InjuryDbTableVtableRva);
            mem.PutInt64(new IntPtr(injTablePtr + layout.InjuryTableIndexVecOffset), injIdxArr);
            mem.PutInt64(new IntPtr(injTablePtr + layout.InjuryTableIndexVecOffset + 8), injIdxArr + 40);

            // Injury 0: Pulled Hamstring (min=14, extra=10 => max=24, recurring=true, contagious=false)
            mem.PutInt64(new IntPtr(injRec0), injVt);
            mem.PutInt32(new IntPtr(injRec0 + 0x08), 0);
            mem.PutInt32(new IntPtr(injRec0 + 0x0C), 500001);
            PutSiCoreStr(injRec0 + 0x18, heap + 0x0A00, "Pulled Hamstring");
            PutSiCoreStr(injRec0 + 0x20, heap + 0x0A80, "a pulled hamstring");
            mem.PutInt16Raw(new IntPtr(injRec0 + 0x38), 14);
            mem.PutInt16Raw(new IntPtr(injRec0 + 0x3A), 10);
            mem.PutByteRaw(new IntPtr(injRec0 + 0x64), 2);
            mem.PutByteRaw(new IntPtr(injRec0 + 0x65), 3);
            mem.PutByteRaw(new IntPtr(injRec0 + 0x6B), 0);
            mem.PutByteRaw(new IntPtr(injRec0 + 0x6C), 4);
            mem.PutByteRaw(new IntPtr(injRec0 + 0x71), 1);

            // Injury 1: Deleted sentinel (category = 0xFE -> must be skipped!)
            mem.PutInt64(new IntPtr(injRec1), injVt);
            mem.PutInt32(new IntPtr(injRec1 + 0x08), 1);
            mem.PutInt32(new IntPtr(injRec1 + 0x0C), 500002);
            PutSiCoreStr(injRec1 + 0x18, heap + 0x0B00, "Deleted Injury");
            mem.PutByteRaw(new IntPtr(injRec1 + 0x64), 0xFE);

            // Injury 2: Viral Infection (min=5, extra=3 => max=8, contagious=true)
            mem.PutInt64(new IntPtr(injRec2), injVt);
            mem.PutInt32(new IntPtr(injRec2 + 0x08), 2);
            mem.PutInt32(new IntPtr(injRec2 + 0x0C), 500003);
            PutSiCoreStr(injRec2 + 0x18, heap + 0x0B80, "Viral Infection");
            mem.PutInt16Raw(new IntPtr(injRec2 + 0x38), 5);
            mem.PutInt16Raw(new IntPtr(injRec2 + 0x3A), 3);
            mem.PutByteRaw(new IntPtr(injRec2 + 0x64), 1);
            mem.PutByteRaw(new IntPtr(injRec2 + 0x65), 2);
            mem.PutByteRaw(new IntPtr(injRec2 + 0x6B), 1);
            mem.PutByteRaw(new IntPtr(injRec2 + 0x6C), 2);
            mem.PutByteRaw(new IntPtr(injRec2 + 0x71), 0);

            // Injury 3: Wrong RTTI vtable -> must be skipped!
            mem.PutInt64(new IntPtr(injRecBad), bogusVt);
            mem.PutInt32(new IntPtr(injRecBad + 0x08), 3);
            mem.PutInt32(new IntPtr(injRecBad + 0x0C), 500004);
            PutSiCoreStr(injRecBad + 0x18, heap + 0x0C00, "Corrupt Entry");

            mem.PutInt64(new IntPtr(injIdxArr + 0), injRec0);
            mem.PutInt64(new IntPtr(injIdxArr + 8), injRec1);
            mem.PutInt64(new IntPtr(injIdxArr + 16), injRec2);
            mem.PutInt64(new IntPtr(injIdxArr + 24), injRecBad);
            mem.PutInt64(new IntPtr(injIdxArr + 32), 0L);

            // ---- B. Wire synthetic CLUB + CLUB_FINANCE + CLUB_EXTRA + ATTENDANCE + MAIN TEAM ----
            long clubTablePtr = heap + 0x2000;
            long clubVecObj = heap + 0x2100;
            long clubArr = heap + 0x2200;
            long club0 = heap + 0x3000;
            long clubFin = heap + 0x4000;
            long clubExtra = heap + 0x5000;
            long clubAtt = heap + 0x5500;
            long clubTeamsArr = heap + 0x5600;
            long mainTeam = heap + 0x5700;

            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.ClubTableOffset), clubTablePtr);
            mem.PutInt64(new IntPtr(clubTablePtr), modBase + layout.ClubDbTableVtableRva);
            mem.PutInt64(new IntPtr(clubTablePtr + layout.ClubTableVecOffset), clubVecObj);
            mem.PutInt64(new IntPtr(clubVecObj), clubArr);
            mem.PutInt64(new IntPtr(clubVecObj + 8), clubArr + 8);
            mem.PutInt64(new IntPtr(clubArr), club0);

            mem.PutInt64(new IntPtr(club0), clubVt);
            mem.PutInt32(new IntPtr(club0 + 0x08), 0);
            mem.PutInt32(new IntPtr(club0 + 0x0C), 680);
            mem.PutInt64(new IntPtr(club0 + 0x18), clubTeamsArr);
            mem.PutInt64(new IntPtr(club0 + 0x20), clubTeamsArr + 8);
            mem.PutInt64(new IntPtr(club0 + 0xB0), clubAtt);
            mem.PutInt64(new IntPtr(club0 + 0x100), clubExtra);
            mem.PutInt64(new IntPtr(club0 + 0x150), clubFin);
            mem.PutInt16Raw(new IntPtr(club0 + 0x166), 9400); // worldReputation

            mem.PutInt64(new IntPtr(clubTeamsArr), mainTeam);
            mem.PutInt16Raw(new IntPtr(mainTeam + 0xA8), 9250); // reputation

            // CLUB_FINANCE fields
            mem.PutInt64(new IntPtr(clubFin), clubFinVt);
            mem.PutInt32(new IntPtr(clubFin + 0x0C), 125_000_000); // balance
            mem.PutInt32(new IntPtr(clubFin + 0x10), Float32CodecHelper.FloatToInt32Bits(54.5f)); // avgTicketPrice
            mem.PutInt32(new IntPtr(clubFin + 0x14), Float32CodecHelper.FloatToInt32Bits(890.25f)); // avgSeasonTicketPrice
            mem.PutByteRaw(new IntPtr(clubFin + 0x30), 0); // transferEmbargoType
            mem.PutByteRaw(new IntPtr(clubFin + 0x33), 0x02); // inAdministration = true
            mem.PutByteRaw(new IntPtr(clubFin + 0x34), 2); // sugarDaddy = 2
            mem.PutInt32(new IntPtr(clubFin + 0x7C4), 85_000_000); // transferBudget
            mem.PutInt32(new IntPtr(clubFin + 0x808), 4_200_000); // wageBudget
            mem.PutByteRaw(new IntPtr(clubFin + 0x8AD), 18); // corporateFacilities

            // CLUB_EXTRA fields
            mem.PutInt32(new IntPtr(clubExtra + 0xC0), 53000); // seasonTicketHolders
            mem.PutInt32(new IntPtr(clubExtra + 0xF8), 82_000_000); // socialMediaFollowers
            mem.PutByteRaw(new IntPtr(clubExtra + 0x120), 20); // trainingFacilities
            mem.PutByteRaw(new IntPtr(clubExtra + 0x121), 17); // clubMorale
            mem.PutByteRaw(new IntPtr(clubExtra + 0x126), 16); // youthImportance
            mem.PutByteRaw(new IntPtr(clubExtra + 0x12B), 19); // youthFacilities
            mem.PutByteRaw(new IntPtr(clubExtra + 0x12C), 18); // juniorCoaching
            mem.PutByteRaw(new IntPtr(clubExtra + 0x12D), 17); // youthRecruitment

            // CLUB_ATTENDANCE fields
            mem.PutInt32(new IntPtr(clubAtt + 0x68), 73200);
            mem.PutInt32(new IntPtr(clubAtt + 0x6C), 68000);
            mem.PutInt32(new IntPtr(clubAtt + 0x70), 74879);

            // ---- C. Wire synthetic LANGUAGE + NATION + PERSON (with FullContract, LoanContract, Relationships) ----
            long langTablePtr = heap + 0x7000;
            long langIdxArr = heap + 0x7100;
            long langRec0 = heap + 0x7200;
            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.LanguageTableOffset), langTablePtr);
            mem.PutInt64(new IntPtr(langTablePtr), modBase + layout.LanguageDbTableVtableRva);
            mem.PutInt64(new IntPtr(langTablePtr + layout.LanguageTableIndexVecOffset), langIdxArr);
            mem.PutInt64(new IntPtr(langTablePtr + layout.LanguageTableIndexVecOffset + 8), langIdxArr + 8);
            mem.PutInt64(new IntPtr(langIdxArr), langRec0);
            mem.PutInt64(new IntPtr(langRec0), langVt);
            mem.PutInt32(new IntPtr(langRec0 + 0x08), 0);
            mem.PutInt32(new IntPtr(langRec0 + 0x0C), 1000001);
            PutSiCoreStr(langRec0 + 0x18, heap + 0x7300, "English");

            long nat0 = heap + 0x8000;
            mem.PutInt64(new IntPtr(nat0), natVt);
            mem.PutInt32(new IntPtr(nat0 + 0x08), 5);
            mem.PutInt32(new IntPtr(nat0 + 0x0C), 765);

            long personTablePtr = heap + 0x9000;
            long personVecObj = heap + 0x9100;
            long personArr = heap + 0x9200;
            long fullPlayer = heap + 0xA000;
            long pSub = fullPlayer + 0x288;
            long apSub = fullPlayer + 0x300;
            long mainContract = heap + 0xB000;
            long secContract = heap + 0xB200;
            long relVecObj = heap + 0xB400;
            long relArr = heap + 0xB500;

            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.PersonTableOffset), personTablePtr);
            mem.PutInt64(new IntPtr(personTablePtr), modBase + layout.PersonDbTableVtableRva);
            mem.PutInt64(new IntPtr(personTablePtr + layout.PersonTableVecOffset), personVecObj);
            mem.PutInt64(new IntPtr(personVecObj), personArr);
            mem.PutInt64(new IntPtr(personVecObj + 8), personArr + 8);
            mem.PutInt64(new IntPtr(personArr), pSub);

            // ACTUAL_PLAYER fields
            mem.PutInt64(new IntPtr(fullPlayer + 0x08), vbTable);
            mem.PutInt64(new IntPtr(fullPlayer + 0x148), modBase + layout.PlayingDataVtableRva);
            mem.PutByteRaw(new IntPtr(fullPlayer + 0x278), 0x80); // PlayerScaled = true (< 0 as sbyte)
            mem.PutByteRaw(new IntPtr(fullPlayer + 0x150 + 56), 55); // dirtiness = 11
            mem.PutByteRaw(new IntPtr(fullPlayer + 0x150 + 59), 80); // consistency = 16
            mem.PutByteRaw(new IntPtr(fullPlayer + 0x150 + 62), 85); // importantMatches = 17
            mem.PutByteRaw(new IntPtr(fullPlayer + 0x150 + 63), 30); // injuryProneness = 6
            mem.PutByteRaw(new IntPtr(fullPlayer + 0x150 + 64), 70); // versatility = 14
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x22E), 184); // height
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x258), 9600); // sharpness
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x25A), 120); // fatigue
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x25C), 9800); // condition
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x25E), 8400); // homeRep
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x260), 8700); // currentRep
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x262), 8200); // worldRep
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x264), 172); // CA
            mem.PutInt16Raw(new IntPtr(fullPlayer + 0x266), 188); // PA
            mem.PutByteRaw(new IntPtr(fullPlayer + 0x26C), 19); // morale

            // PERSON fields
            mem.PutInt64(new IntPtr(pSub), personVt);
            mem.PutInt32(new IntPtr(pSub + 0x08), 0);
            mem.PutInt32(new IntPtr(pSub + 0x0C), 20001234);
            mem.PutByteRaw(new IntPtr(pSub + 0x18), ExtendedRamFieldRegistry.PersonNewgenBitMask); // isNewgen = true
            mem.PutByteRaw(new IntPtr(pSub + 0x70), 15); // adaptability
            mem.PutByteRaw(new IntPtr(pSub + 0x71), 18); // ambition
            mem.PutByteRaw(new IntPtr(pSub + 0x72), 14); // loyalty
            mem.PutByteRaw(new IntPtr(pSub + 0x73), 16); // pressure
            mem.PutByteRaw(new IntPtr(pSub + 0x74), 19); // professionalism
            mem.PutByteRaw(new IntPtr(pSub + 0x75), 13); // sportsmanship
            mem.PutByteRaw(new IntPtr(pSub + 0x76), 12); // temperament
            mem.PutByteRaw(new IntPtr(pSub + 0x77), 5);  // controversy

            // ACTUAL_PERSON subobject
            mem.PutInt64(new IntPtr(apSub + 0x50), relVecObj);
            mem.PutInt16Raw(new IntPtr(apSub + 0x60), 15);   // Jan 16
            mem.PutInt16Raw(new IntPtr(apSub + 0x62), 2004); // 2004-01-16
            mem.PutByteRaw(new IntPtr(apSub + 0x64), 0);     // English primary
            mem.PutInt64(new IntPtr(apSub + 0x80), mainContract);
            mem.PutInt64(new IntPtr(apSub + 0x88), secContract);
            mem.PutInt16Raw(new IntPtr(apSub + 0x10C), 24);  // intlCaps
            mem.PutInt16Raw(new IntPtr(apSub + 0x10E), 9);   // intlGoals
            mem.PutByteRaw(new IntPtr(apSub + 0x110), 11);   // u21Caps
            mem.PutByteRaw(new IntPtr(apSub + 0x111), 4);    // u21Goals

            // FULL_CONTRACT at mainContract
            mem.PutInt64(new IntPtr(mainContract), fullConVt);
            mem.PutInt64(new IntPtr(mainContract + 0x10), club0);
            mem.PutInt32(new IntPtr(mainContract + 0x20), 250_000); // £250k/wk -> £13M/yr
            mem.PutByteRaw(new IntPtr(mainContract + 0x2B), 0x00);  // not rolling
            mem.PutInt16Raw(new IntPtr(mainContract + 0x44), 182);  // start day
            mem.PutInt16Raw(new IntPtr(mainContract + 0x46), 2025);
            mem.PutInt16Raw(new IntPtr(mainContract + 0x48), 180);  // expiry day
            mem.PutInt16Raw(new IntPtr(mainContract + 0x4A), 2030);
            mem.PutByteRaw(new IntPtr(mainContract + 0x58), 1);     // transferType
            mem.PutByteRaw(new IntPtr(mainContract + 0x5D), 10);    // squadNumber #10
            mem.PutInt64(new IntPtr(mainContract + 0x68), heap + 0xC000);
            mem.PutInt64(new IntPtr(mainContract + 0x70), heap + 0xC000 + 24); // 3 bonuses (3*8)
            mem.PutInt64(new IntPtr(mainContract + 0x80), heap + 0xC100);
            mem.PutInt64(new IntPtr(mainContract + 0x88), heap + 0xC100 + 64); // 2 clauses (2*32)
            mem.PutByteRaw(new IntPtr(mainContract + 0xC2), 1);     // job
            mem.PutByteRaw(new IntPtr(mainContract + 0xC4), 2);     // squadStatus

            // LOAN_CONTRACT at secContract
            mem.PutInt64(new IntPtr(secContract), loanConVt);
            mem.PutInt64(new IntPtr(secContract + 0x10), club0);
            mem.PutInt32(new IntPtr(secContract + 0x20), 50_000);
            mem.PutByteRaw(new IntPtr(secContract + 0x2B), 0x08);   // rolling flag
            mem.PutInt16Raw(new IntPtr(secContract + 0x48), 150);
            mem.PutInt16Raw(new IntPtr(secContract + 0x4A), 2027);
            mem.PutByteRaw(new IntPtr(secContract + 0x5D), 0xFF);   // unset squad number

            // Relationships vector: [0]=Club (club0), [1]=Nation (nat0), [2]=Unreadable pointer (must survive safely!)
            mem.PutInt64(new IntPtr(relVecObj), relArr);
            mem.PutInt64(new IntPtr(relVecObj + 8), relArr + 48); // 3 * 16 bytes
            mem.PutInt64(new IntPtr(relArr + 0x00), club0);
            mem.PutByteRaw(new IntPtr(relArr + 0x0A), 2);
            mem.PutByteRaw(new IntPtr(relArr + 0x0B), 9);
            mem.PutInt64(new IntPtr(relArr + 0x10), nat0);
            mem.PutByteRaw(new IntPtr(relArr + 0x1A), 8);
            mem.PutByteRaw(new IntPtr(relArr + 0x1B), 5);
            mem.PutInt64(new IntPtr(relArr + 0x20), 0x7FFF00009999L); // unmapped bad ptr
            mem.PutByteRaw(new IntPtr(relArr + 0x2A), 1);
            mem.PutByteRaw(new IntPtr(relArr + 0x2B), 4);

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(modBase), layout);
            int writesBefore = mem.WriteOps;

            // ---- Verify BuildExtendedTablesStatusJson includes "injury" ----
            string statusJson = engine.BuildExtendedTablesStatusJson();
            Check(statusJson.Contains("\"injury\":{\"ready\":true,\"count\":5"), "Tables status exposes injury table metadata", statusJson);

            // ---- Verify TryReadAllInjuriesRam ----
            Check(engine.TryReadAllInjuriesRam(out var injuries, out string injErr) && string.IsNullOrEmpty(injErr),
                "TryReadAllInjuriesRam succeeds", injErr);
            Equal(2, injuries.Count, "Injury list skips deleted (0xFE), bad RTTI, and NULL entries (2 valid remain)");
            Equal(0, injuries[0].DbIndex, "Injury[0] dbIndex == 0");
            Equal(500001L, injuries[0].Uid, "Injury[0] uid == 500001");
            Equal("Pulled Hamstring", injuries[0].Name, "Injury[0] name");
            Equal("a pulled hamstring", injuries[0].ShortName, "Injury[0] shortName");
            Equal(14, injuries[0].MinDays, "Injury[0] minDays == 14");
            Equal(10, injuries[0].ExtraDays, "Injury[0] extraDays == 10");
            Equal(24, injuries[0].MaxDays, "Injury[0] maxDays == 24");
            Equal(4, injuries[0].Severity, "Injury[0] severity == 4");
            Equal(true, injuries[0].IsRecurring, "Injury[0] isRecurring == true");
            Equal(false, injuries[0].Contagious, "Injury[0] contagious == false");
            Equal("dbr_6_0", injuries[0].RefKey, "Injury[0] refKey == dbr_6_0");
            Equal("Viral Infection", injuries[1].Name, "Injury[1] name");
            Equal(true, injuries[1].Contagious, "Injury[1] contagious == true");
            Equal("dbr_6_2", injuries[1].RefKey, "Injury[1] refKey == dbr_6_2");

            string injJson = RamPhase3Helper.SerializeInjuriesJson(injuries, 1);
            Check(injJson.Contains("\"ok\":true") && injJson.Contains("\"source\":\"ram\"") && injJson.Contains("\"count\":2")
                && injJson.Contains("\"refKey\":\"dbr_6_0\"") && injJson.Contains("\"minDays\":14") && injJson.Contains("\"maxDays\":24"),
                "SerializeInjuriesJson matches expected schema");

            // ---- Verify TryReadClubFinancesSnapshotRam ----
            Check(engine.TryReadClubFinancesSnapshotRam(680, 0, out var clubSnap, out string cfErr) && string.IsNullOrEmpty(cfErr),
                "TryReadClubFinancesSnapshotRam succeeds", cfErr);
            Equal(680L, clubSnap.ClubUid, "Club finances clubUid == 680");
            Equal(0, clubSnap.ClubDbIndex, "Club finances clubDbIndex == 0");
            Equal(125_000_000, clubSnap.Balance ?? 0, "Club balance");
            Equal(85_000_000, clubSnap.TransferBudget ?? 0, "Club transferBudget");
            Equal(4_200_000, clubSnap.WageBudget ?? 0, "Club wageBudget");
            Equal(2, clubSnap.SugarDaddy ?? -1, "Club sugarDaddy");
            Equal(0, clubSnap.TransferEmbargoType ?? -1, "Club transferEmbargoType");
            Equal(true, clubSnap.InAdministration ?? false, "Club inAdministration");
            Check(clubSnap.AvgTicketPrice.HasValue && Math.Abs(clubSnap.AvgTicketPrice.Value - 54.5f) < 0.01f, "Club avgTicketPrice == 54.5");
            Check(clubSnap.AvgSeasonTicketPrice.HasValue && Math.Abs(clubSnap.AvgSeasonTicketPrice.Value - 890.25f) < 0.01f, "Club avgSeasonTicketPrice == 890.25");
            Equal(18, clubSnap.CorporateFacilities ?? 0, "Club corporateFacilities");
            Equal(20, clubSnap.TrainingFacilities ?? 0, "Club trainingFacilities");
            Equal(19, clubSnap.YouthFacilities ?? 0, "Club youthFacilities");
            Equal(18, clubSnap.JuniorCoaching ?? 0, "Club juniorCoaching");
            Equal(17, clubSnap.YouthRecruitment ?? 0, "Club youthRecruitment");
            Equal(16, clubSnap.YouthImportance ?? 0, "Club youthImportance");
            Equal(17, clubSnap.ClubMorale ?? 0, "Club clubMorale");
            Equal(53000, clubSnap.SeasonTicketHolders ?? 0, "Club seasonTicketHolders");
            Equal(82_000_000, clubSnap.SocialMediaFollowers ?? 0, "Club socialMediaFollowers");
            Equal(73200, clubSnap.AvgAttendance ?? 0, "Club avgAttendance");
            Equal(68000, clubSnap.MinAttendance ?? 0, "Club minAttendance");
            Equal(74879, clubSnap.MaxAttendance ?? 0, "Club maxAttendance");
            Equal(9400, clubSnap.WorldReputation ?? 0, "Club worldReputation");
            Equal(9250, clubSnap.Reputation ?? 0, "Club reputation");

            string cfJson = RamPhase3Helper.SerializeClubFinancesJson(clubSnap);
            Check(cfJson.Contains("\"ok\":true") && cfJson.Contains("\"source\":\"ram\"")
                && cfJson.Contains("\"balance\":125000000") && cfJson.Contains("\"transferBudget\":85000000")
                && cfJson.Contains("\"wageBudget\":4200000") && cfJson.Contains("\"inAdministration\":true")
                && cfJson.Contains("\"trainingFacilities\":20") && cfJson.Contains("\"avgAttendance\":73200")
                && cfJson.Contains("\"worldReputation\":9400") && cfJson.Contains("\"reputation\":9250"),
                "SerializeClubFinancesJson matches expected schema");

            // ---- Verify TryReadPersonIntelRam ----
            Check(engine.TryReadPersonIntelRam(0, 20001234, "p_20001234_db_0", out var pIntel, out string piErr) && string.IsNullOrEmpty(piErr),
                "TryReadPersonIntelRam succeeds", piErr);
            Equal(20001234L, pIntel.Uid, "PersonIntel uid");
            Equal(0, pIntel.DbIndex, "PersonIntel dbIndex");
            Equal("ActualPlayer", pIntel.RamClass, "PersonIntel ramClass");
            Equal(true, pIntel.IsNewgen, "PersonIntel isNewgen");
            Equal("English", pIntel.PrimaryLanguageName, "PersonIntel primaryLanguageName");
            Equal(1, pIntel.Languages.Count, "PersonIntel languages count");
            Equal(true, pIntel.HasActualPerson, "PersonIntel hasActualPerson");
            Equal(2004, pIntel.DobYear, "PersonIntel dobYear");
            Equal("2004-01-16", pIntel.DobIso, "PersonIntel dobIso");
            Equal(24, pIntel.IntlCaps, "PersonIntel intlCaps");
            Equal(9, pIntel.IntlGoals, "PersonIntel intlGoals");
            Equal(11, pIntel.U21Caps, "PersonIntel u21Caps");
            Equal(4, pIntel.U21Goals, "PersonIntel u21Goals");
            Equal(19, pIntel.Professionalism, "PersonIntel professionalism");
            Equal(172, pIntel.PlayerCa, "PersonIntel playerCa");
            Equal(188, pIntel.PlayerPa, "PersonIntel playerPa");
            Equal(16, pIntel.PlayerConsistency, "PersonIntel decoded scaled consistency == 16");
            Equal(17, pIntel.PlayerImportantMatches, "PersonIntel decoded scaled importantMatches == 17");
            Equal(6, pIntel.PlayerInjuryProneness, "PersonIntel decoded scaled injuryProneness == 6");
            Check(pIntel.Contract != null, "PersonIntel main contract resolved");
            Equal("full", pIntel.Contract.ContractKind, "Main contract kind == full");
            Equal(680L, pIntel.Contract.ClubUid, "Main contract clubUid == 680");
            Equal(0, pIntel.Contract.ClubDbIndex, "Main contract clubDbIndex == 0");
            Equal(250_000, pIntel.Contract.WeeklyWage, "Main contract weeklyWage == 250000");
            Equal(13_000_000L, pIntel.Contract.AnnualWage, "Main contract annualWage == 13000000");
            Equal(false, pIntel.Contract.IsRolling, "Main contract isRolling == false");
            Equal("2030-06-30", pIntel.Contract.ExpiryDateIso, "Main contract expiryDateIso == 2030-06-30");
            Equal(10, pIntel.Contract.SquadNumber ?? -1, "Main contract squadNumber == 10");
            Equal(3, pIntel.Contract.BonusCount ?? -1, "Main contract bonusCount == 3");
            Equal(2, pIntel.Contract.ClauseCount ?? -1, "Main contract clauseCount == 2");
            Check(pIntel.SecondaryContract != null && pIntel.SecondaryContract.ContractKind == "loan" && pIntel.SecondaryContract.IsRolling,
                "Secondary loan contract resolved with isRolling=true");
            Equal(3, pIntel.Relationships.Count, "Relationships count == 3 (unreadable target handled gracefully)");
            Equal("club", pIntel.Relationships[0].EntityKind, "Relationship[0] entityKind == club");
            Equal(680L, pIntel.Relationships[0].TargetUid, "Relationship[0] club targetUid == 680");
            Equal("nation", pIntel.Relationships[1].EntityKind, "Relationship[1] entityKind == nation");
            Equal(765L, pIntel.Relationships[1].TargetUid, "Relationship[1] nation targetUid == 765");
            Equal("unknown", pIntel.Relationships[2].EntityKind, "Relationship[2] unreadable target degrades safely to unknown");

            string piJson = RamPhase3Helper.SerializePersonIntelJson(pIntel);
            Check(piJson.Contains("\"ok\":true") && piJson.Contains("\"source\":\"ram\"")
                && piJson.Contains("\"ramClass\":\"ActualPlayer\"") && piJson.Contains("\"primaryLanguageName\":\"English\"")
                && piJson.Contains("\"weeklyWage\":250000") && piJson.Contains("\"expiryDateIso\":\"2030-06-30\"")
                && piJson.Contains("\"relationships\":{\"count\":3"),
                "SerializePersonIntelJson matches expected schema");

            // ---- Confirm STRICTLY READ-ONLY: ZERO RAM writes performed by any Phase 3 reader! ----
            Equal(writesBefore, mem.WriteOps, "All Phase 3 RAM readers performed ZERO RAM writes");

            // ---- Corrupted pointer & bad vtable safety checks ----
            // 1. Corrupted CLUB_FINANCE RTTI -> omits finance fields safely without crashing, keeps extra/attendance/rep!
            mem.PutInt64(new IntPtr(clubFin), bogusVt);
            Check(engine.TryReadClubFinancesSnapshotRam(680, 0, out var partialClub, out _)
                && partialClub.Ok && !partialClub.Balance.HasValue && partialClub.TrainingFacilities == 20,
                "Corrupted CLUB_FINANCE RTTI safely omits finance sub-struct while preserving valid sections");

            // 2. Corrupted contract RTTI -> omits contract safely without crashing person intel!
            mem.PutInt64(new IntPtr(mainContract), bogusVt);
            mem.PutInt64(new IntPtr(apSub + 0x50), 0x7FFF0000AAAAL); // corrupted relationships ptr
            Check(engine.TryReadPersonIntelRam(0, 20001234, "p_20001234_db_0", out var partialPerson, out _)
                && partialPerson.Ok && partialPerson.Contract == null && partialPerson.Relationships.Count == 0,
                "Corrupted contract RTTI & bad relationships ptr fail safely without crashing person intel");

            // 3. Corrupted INJURY table vtable -> fails cleanly with mismatch error
            mem.PutInt64(new IntPtr(injTablePtr), modBase + 0x9999);
            engine.InvalidateInjuryCache();
            Check(!engine.TryReadAllInjuriesRam(out _, out string injVtErr)
                && injVtErr.StartsWith("injury_table_vtable_mismatch", StringComparison.Ordinal),
                "Corrupted injury table vtable fails safely without crash");

            // Confirm still ZERO RAM writes!
            Equal(writesBefore, mem.WriteOps, "Phase 3 error/corruption paths performed ZERO RAM writes");
        }

        private static void TestRamPhase4ContractClausesAndReleaseClauseScanner()
        {
            // 1. Verify all 8 release clause types & exact non-release classification across 0..41
            var expectedReleaseTypes = new Dictionary<byte, (string code, string label)>
            {
                [0] = ("min_fee_release", "Min Fee Release Clause"),
                [1] = ("relegation_release", "Relegation Release Clause"),
                [2] = ("non_promotion_release", "Non-Promotion Release Clause"),
                [16] = ("min_fee_release_foreign", "Min Fee Release (Foreign Clubs)"),
                [17] = ("min_fee_release_higher_div", "Min Fee Release (Higher Division)"),
                [18] = ("min_fee_release_domestic", "Min Fee Release (Domestic Clubs)"),
                [27] = ("min_fee_release_main_cont", "Min Fee Release (Main Continental)"),
                [31] = ("min_fee_release_any_cont", "Min Fee Release (Any Continental)")
            };

            int releaseCount = 0;
            int bonusCount = 0;
            for (byte t = 0; t <= 41; t++)
            {
                bool isRel = RamPhase4ClauseHelper.IsReleaseClauseType(t);
                Equal(expectedReleaseTypes.ContainsKey(t), isRel, $"IsReleaseClauseType({t})");
                var entry = RamPhase4ClauseHelper.DecodeEntry(12_500_000, 15, t, 3);
                Equal((int)t, entry.TypeId, $"DecodeEntry({t}).TypeId");
                Equal(3, entry.Flags, $"DecodeEntry({t}).Flags");
                Equal(isRel, entry.IsReleaseClause, $"DecodeEntry({t}).IsReleaseClause");
                if (isRel)
                {
                    releaseCount++;
                    var exp = expectedReleaseTypes[t];
                    Equal(exp.code, entry.Code, $"Release clause {t} code");
                    Equal(exp.label, entry.Label, $"Release clause {t} label");
                    Equal("release_clause", entry.Category, $"Release clause {t} category");
                    Equal(12_500_000, entry.Value, $"Release clause {t} preserves Value");
                    Check(!entry.SubValue.HasValue, $"Release clause {t} strips SubValue per HasSubValueMask");
                }
                if (entry.Category == "bonus") bonusCount++;
            }
            Equal(8, releaseCount, "Exactly 8 release clause types verified");
            Equal(11, bonusCount, "Exactly 11 bonus types verified (10 + 32..41)");
            Equal(false, RamPhase4ClauseHelper.IsReleaseClauseType(42), "Out-of-range typeId 42 is not release clause");

            // 2. Verify HasValue & HasSubValue bitmask handling on representative clauses/bonuses
            var wageRise = RamPhase4ClauseHelper.DecodeEntry(999_999, 10, 3, 1);
            Equal("yearly_wage_rise", wageRise.Code, "Type 3 code");
            Equal("wage_clause", wageRise.Category, "Type 3 category");
            Equal(0, wageRise.Value, "Type 3 masks out unused Value");
            Equal(10, wageRise.SubValue ?? -1, "Type 3 preserves SubValue %");

            var wageRiseUnset = RamPhase4ClauseHelper.DecodeEntry(0, -1, 3, 0);
            Check(!wageRiseUnset.SubValue.HasValue, "Negative rawSubValue (-1) decodes to null SubValue");

            var goalLandmark = RamPhase4ClauseHelper.DecodeEntry(500_000, 20, 10, 2);
            Equal("goal_landmark_bonus", goalLandmark.Code, "Type 10 code");
            Equal("bonus", goalLandmark.Category, "Type 10 category");
            Equal(500_000, goalLandmark.Value, "Type 10 Value");
            Equal(20, goalLandmark.SubValue ?? -1, "Type 10 SubValue goals");

            var matchHighest = RamPhase4ClauseHelper.DecodeEntry(12345, 7, 12, 0);
            Equal("match_highest_earner", matchHighest.Code, "Type 12 code");
            Equal(0, matchHighest.Value, "Type 12 Value masked to 0");
            Check(!matchHighest.SubValue.HasValue, "Type 12 SubValue masked to null");

            var sellOn = RamPhase4ClauseHelper.DecodeEntry(0, 25, 9, 0);
            Equal("sell_on_profit_pct", sellOn.Code, "Type 9 code");
            Equal("sell_on", sellOn.Category, "Type 9 category");
            Equal(25, sellOn.SubValue ?? -1, "Type 9 SubValue %");

            var clubOpt = RamPhase4ClauseHelper.DecodeEntry(0, 2, 22, 0);
            Equal("club_option_ext", clubOpt.Code, "Type 22 code");
            Equal("extension", clubOpt.Category, "Type 22 category");
            Equal(2, clubOpt.SubValue ?? -1, "Type 22 SubValue years");

            var appBonus = RamPhase4ClauseHelper.DecodeEntry(25_000, 99, 32, 0);
            Equal("appearance_bonus", appBonus.Code, "Type 32 code");
            Equal("bonus", appBonus.Category, "Type 32 category");
            Equal(25_000, appBonus.Value, "Type 32 Value");
            Check(!appBonus.SubValue.HasValue, "Type 32 masks out unused SubValue");

            var gaLandmark = RamPhase4ClauseHelper.DecodeEntry(1_000_000, 30, 41, 1);
            Equal("ga_landmark_bonus", gaLandmark.Code, "Type 41 code");
            Equal("bonus", gaLandmark.Category, "Type 41 category");
            Equal(1_000_000, gaLandmark.Value, "Type 41 Value");
            Equal(30, gaLandmark.SubValue ?? -1, "Type 41 SubValue G+A");

            string entryJson = RamPhase4ClauseHelper.SerializeClauseEntryJson(goalLandmark);
            Check(entryJson.Contains("\"typeId\":10") && entryJson.Contains("\"code\":\"goal_landmark_bonus\"")
                && entryJson.Contains("\"category\":\"bonus\"") && entryJson.Contains("\"value\":500000")
                && entryJson.Contains("\"subValue\":20") && entryJson.Contains("\"isReleaseClause\":false"),
                "SerializeClauseEntryJson exact schema", entryJson);

            // 3. Synthetic RAM end-to-end test: FULL_CONTRACT decoding + PersonIntel JSON + Global Release Clause Scanner
            const long modBase = 0x180000000L;
            const long heap = 0x280000000L;
            var mem = new SyntheticRamAccessor();
            mem.Allocate(modBase, 0x10000, readOnly: true);
            mem.Allocate(heap, 0x80000, readOnly: false);

            var layout = new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)modBase,
                SizeOfImage = 0x10000,
                DatabaseInstanceRva = 0x2000,
                PersonTableOffset = 0x68,
                PersonTableVecOffset = 0x80,
                PersonDbTableVtableRva = 0x1000,
                PlayingDataVtableRva = 0x1100,
                ActualPlayerTypeDescRva = 0x3000,
                ActualNonPlayerTypeDescRva = 0x3010,
                HumanNonPlayerTypeDescRva = 0x3020,
                PlayerAndNonPlayerTypeDescRva = 0x3030,
                ClubTableOffset = 0x10,
                ClubTableVecOffset = 0x80,
                ClubDbTableVtableRva = 0x1180,
                ClubTypeDescRva = 0x3080,
                ContractTypeDescRva = 0x3400,
                FullContractTypeDescRva = 0x3410,
                BasicContractTypeDescRva = 0x3420,
                LoanContractTypeDescRva = 0x3430
            };

            long nextStrAddr = heap + 0x50000;
            void PutSiCoreStr(long fieldSlotAddr, string val)
            {
                long bufBase = nextStrAddr;
                byte[] utf8 = System.Text.Encoding.UTF8.GetBytes(val);
                mem.PutInt32(new IntPtr(bufBase), 1);
                mem.PutInt32(new IntPtr(bufBase + 4), utf8.Length);
                for (int bi = 0; bi < utf8.Length; bi++)
                    mem.PutByteRaw(new IntPtr(bufBase + 8 + bi), utf8[bi]);
                mem.PutByteRaw(new IntPtr(bufBase + 8 + utf8.Length), 0);
                mem.PutInt64(new IntPtr(fieldSlotAddr), bufBase + 4);
                nextStrAddr += ((utf8.Length + 16) + 7) & ~7;
            }

            long PutNameEntry(string val)
            {
                long entryAddr = nextStrAddr;
                nextStrAddr += 16;
                PutSiCoreStr(entryAddr, val);
                return entryAddr;
            }

            void PutClause8B(long addr, int val, short subVal, byte typeId, byte flags)
            {
                mem.PutInt32(new IntPtr(addr + 0x00), val);
                mem.PutInt16Raw(new IntPtr(addr + 0x04), subVal);
                mem.PutByteRaw(new IntPtr(addr + 0x06), typeId);
                mem.PutByteRaw(new IntPtr(addr + 0x07), flags);
            }

            long WireRttiVtable(long vtOff, long colOff, uint tdRva, int subObjOffset = 0)
            {
                long vt = modBase + vtOff;
                long col = modBase + colOff;
                mem.PutInt32(new IntPtr(col + 0), 1);
                mem.PutInt32(new IntPtr(col + 4), subObjOffset);
                mem.PutInt32(new IntPtr(col + 12), (int)tdRva);
                mem.PutInt64(new IntPtr(vt - 8), col);
                return vt;
            }

            long clubVt = WireRttiVtable(0x4100, 0x4120, layout.ClubTypeDescRva);
            long playerVt = WireRttiVtable(0x4200, 0x4220, layout.ActualPlayerTypeDescRva, subObjOffset: 0x288);
            long staffVt = WireRttiVtable(0x4300, 0x4320, layout.ActualNonPlayerTypeDescRva, subObjOffset: 0x100);
            long fullConVt = WireRttiVtable(0x4400, 0x4420, layout.FullContractTypeDescRva);
            long vbTable = modBase + 0x4A00;
            mem.PutInt32(new IntPtr(vbTable + 8), 0x300 - 0x08);

            // Wire 2 synthetic clubs
            long clubA = heap + 0x1000;
            mem.PutInt64(new IntPtr(clubA), clubVt);
            mem.PutInt32(new IntPtr(clubA + 0x08), 10);
            mem.PutInt32(new IntPtr(clubA + 0x0C), 680);
            PutSiCoreStr(clubA + RamPhase4ClauseOffsets.ClubFullNamePtrOffset, "Sporting CP");

            long clubB = heap + 0x1400;
            mem.PutInt64(new IntPtr(clubB), clubVt);
            mem.PutInt32(new IntPtr(clubB + 0x08), 11);
            mem.PutInt32(new IntPtr(clubB + 0x0C), 720);
            mem.PutByteRaw(new IntPtr(clubB + RamPhase3Offsets.ClubGenderByteOffset), 1); // Women's Football club
            PutSiCoreStr(clubB + RamPhase4ClauseOffsets.ClubShortNamePtrOffset, "Real Sociedad");

            // Wrap clubB inside a realistic FM27 db::TEAM* ([TEAM + 0x2F] == 0 -> [TEAM + 0x30] = db::CLUB*)
            long teamBVt = heap + 0x3900;
            long teamB = heap + 0x3980;
            mem.PutInt64(new IntPtr(teamB), teamBVt);
            mem.PutByteRaw(new IntPtr(teamB + RamPhase3Offsets.TeamIsNationalFlagOffset), 0);
            mem.PutInt64(new IntPtr(teamB + RamPhase3Offsets.TeamClubPtrOffset), clubB);

            // Helper to wire a synthetic player with contract entries
            long nextObj = heap + 0x4000;
            long WirePlayer(
                int dbIdx, int uid, string first, string second, string common, string nick,
                int dobYear, int dobDay, short ca, short pa, bool isNewgen,
                byte prof, byte amb, byte rawCons, byte rawImp, byte rawInj,
                long clubPtr, int wage, int expiryYear, int expiryDay,
                (int val, short sub, byte type, byte fl)[] entries)
            {
                long full = nextObj;
                nextObj += 0x500;
                long pSub = full + 0x288;
                long apSub = full + 0x300;

                mem.PutInt64(new IntPtr(full + 0x08), vbTable);
                mem.PutInt64(new IntPtr(full + 0x148), modBase + layout.PlayingDataVtableRva);
                mem.PutByteRaw(new IntPtr(full + 0x278), 0x80); // scaled = true
                mem.PutByteRaw(new IntPtr(full + 0x150 + 59), rawCons);
                mem.PutByteRaw(new IntPtr(full + 0x150 + 62), rawImp);
                mem.PutByteRaw(new IntPtr(full + 0x150 + 63), rawInj);
                mem.PutInt16Raw(new IntPtr(full + 0x264), ca);
                mem.PutInt16Raw(new IntPtr(full + 0x266), pa);

                mem.PutInt64(new IntPtr(pSub), playerVt);
                mem.PutInt32(new IntPtr(pSub + 0x08), dbIdx);
                mem.PutInt32(new IntPtr(pSub + 0x0C), uid);
                if (isNewgen) mem.PutByteRaw(new IntPtr(pSub + 0x18), ExtendedRamFieldRegistry.PersonNewgenBitMask);
                mem.PutByteRaw(new IntPtr(pSub + 0x71), amb);
                mem.PutByteRaw(new IntPtr(pSub + 0x74), prof);

                if (!string.IsNullOrEmpty(nick)) PutSiCoreStr(apSub + RamPhase4ClauseOffsets.ActualPersonNicknamePtrOffset, nick);
                if (!string.IsNullOrEmpty(first)) mem.PutInt64(new IntPtr(apSub + RamPhase4ClauseOffsets.ActualPersonFirstNameEntryPtrOffset), PutNameEntry(first));
                if (!string.IsNullOrEmpty(second)) mem.PutInt64(new IntPtr(apSub + RamPhase4ClauseOffsets.ActualPersonSecondNameEntryPtrOffset), PutNameEntry(second));
                if (!string.IsNullOrEmpty(common)) mem.PutInt64(new IntPtr(apSub + RamPhase4ClauseOffsets.ActualPersonCommonNameEntryPtrOffset), PutNameEntry(common));
                mem.PutInt16Raw(new IntPtr(apSub + ExtendedRamFieldRegistry.ActualPersonDobDayOffset), (short)dobDay);
                mem.PutInt16Raw(new IntPtr(apSub + ExtendedRamFieldRegistry.ActualPersonDobYearOffset), (short)dobYear);

                if (entries != null)
                {
                    long conPtr = nextObj;
                    nextObj += 0x100;
                    long arrPtr = nextObj;
                    nextObj += Math.Max(64, entries.Length * 8 + 16);

                    mem.PutInt64(new IntPtr(apSub + RamPhase3Offsets.ActualPersonMainContractPtrOffset), conPtr);
                    mem.PutInt64(new IntPtr(conPtr), fullConVt);
                    mem.PutInt64(new IntPtr(conPtr + RamPhase3Offsets.ContractClubPtrOffset), clubPtr);
                    mem.PutInt32(new IntPtr(conPtr + RamPhase3Offsets.ContractWeeklyWageOffset), wage);
                    mem.PutInt16Raw(new IntPtr(conPtr + RamPhase3Offsets.ContractExpiryDayOffset), (short)expiryDay);
                    mem.PutInt16Raw(new IntPtr(conPtr + RamPhase3Offsets.ContractExpiryYearOffset), (short)expiryYear);
                    mem.PutInt64(new IntPtr(conPtr + RamPhase4ClauseOffsets.FullContractEntriesBeginOffset), arrPtr);
                    mem.PutInt64(new IntPtr(conPtr + RamPhase4ClauseOffsets.FullContractEntriesEndOffset), arrPtr + entries.Length * 8L);

                    for (int ei = 0; ei < entries.Length; ei++)
                        PutClause8B(arrPtr + ei * 8L, entries[ei].val, entries[ei].sub, entries[ei].type, entries[ei].fl);
                }

                return pSub;
            }

            // Player 0: Wonderkid Newgen (PA 185, CA 142, age 19 in 2027) with TWO release clauses (50M min_fee + 22M relegation) + bonus + sell_on
            long p0 = WirePlayer(
                0, 9001001, "Joao", "Neves", "", "",
                2008, 45, 142, 185, true,
                19, 17, 80, 85, 25,
                clubA, 45_000, 2031, 180,
                new[]
                {
                    (50_000_000, (short)-1, (byte)0, (byte)1),   // min_fee_release = 50M
                    (22_000_000, (short)-1, (byte)1, (byte)0),   // relegation_release = 22M
                    (15_000,     (short)-1, (byte)32, (byte)0),  // appearance_bonus = 15k
                    (0,          (short)15, (byte)8, (byte)0),   // sell_on_fee_pct = 15%
                    (0,          (short)10, (byte)3, (byte)0)    // yearly_wage_rise = 10%
                });

            // Player 1: Elite Star (PA 185, CA 175, age 25 in 2027) with 35M foreign release clause via TEAM* -> CLUB* indirection
            long p1 = WirePlayer(
                1, 9001002, "Martin", "Zubimendi", "Zubimendi", "",
                2002, 30, 175, 185, false,
                18, 16, 90, 80, 35,
                teamB, 140_000, 2029, 180,
                new[]
                {
                    (35_000_000, (short)-1, (byte)16, (byte)2),  // min_fee_release_foreign = 35M
                    (750_000,    (short)15, (byte)10, (byte)0)   // goal_landmark_bonus = 750k (15 goals)
                });

            // Player 2: Veteran (PA 160, CA 156, age 31 in 2027) with 12M UCL release clause (uses Nickname)
            long p2 = WirePlayer(
                2, 9001003, "Carlos", "Soler", "", "El Capitan",
                1996, 10, 156, 160, false,
                16, 15, 75, 70, 40,
                clubA, 95_000, 2028, 180,
                new[]
                {
                    (12_000_000, (short)-1, (byte)27, (byte)0)   // min_fee_release_main_cont = 12M
                });

            // Player 3: No release clauses (only bonuses) -> must NOT appear in release clause scan!
            long p3 = WirePlayer(
                3, 9001004, "No", "Clause", "", "",
                2004, 100, 150, 170, false,
                15, 15, 70, 70, 50,
                clubB, 60_000, 2029, 180,
                new[]
                {
                    (10_000, (short)-1, (byte)32, (byte)0),
                    (20_000, (short)-1, (byte)33, (byte)0)
                });

            // Person 4: Non-player staff -> must be skipped by player scanner!
            long staffObj = nextObj;
            nextObj += 0x300;
            long p4 = staffObj + 0x100;
            mem.PutInt64(new IntPtr(p4), staffVt);
            mem.PutInt32(new IntPtr(p4 + 0x08), 4);
            mem.PutInt32(new IntPtr(p4 + 0x0C), 9001005);

            // Wire PERSON table with 5 entries
            long personTablePtr = heap + 0x0100;
            long personVecObj = heap + 0x0200;
            long personArr = heap + 0x0300;
            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.PersonTableOffset), personTablePtr);
            mem.PutInt64(new IntPtr(personTablePtr), modBase + layout.PersonDbTableVtableRva);
            mem.PutInt64(new IntPtr(personTablePtr + layout.PersonTableVecOffset), personVecObj);
            mem.PutInt64(new IntPtr(personVecObj), personArr);
            mem.PutInt64(new IntPtr(personVecObj + 8), personArr + 40);
            mem.PutInt64(new IntPtr(personArr + 0), p0);
            mem.PutInt64(new IntPtr(personArr + 8), p1);
            mem.PutInt64(new IntPtr(personArr + 16), p2);
            mem.PutInt64(new IntPtr(personArr + 24), p3);
            mem.PutInt64(new IntPtr(personArr + 32), p4);

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(modBase), layout);
            int writesBefore = mem.WriteOps;

            // ---- Verify TryReadPersonIntelRam decodes clauses, bonuses, releaseClauses & minReleaseFee ----
            Check(engine.TryReadPersonIntelRam(0, 9001001, "p_9001001_db_0", out var intel0, out string intelErr) && string.IsNullOrEmpty(intelErr),
                "Phase 4 TryReadPersonIntelRam succeeds", intelErr);
            Check(intel0.Contract != null, "Phase 4 intel contract resolved");
            Equal(22_000_000, intel0.Contract.MinReleaseFee ?? 0, "minReleaseFee picks lowest positive release clause (22M vs 50M)");
            Equal(2, intel0.Contract.ReleaseClauses.Count, "Contract.ReleaseClauses count == 2");
            Equal(4, intel0.Contract.Clauses.Count, "Contract.Clauses count == 4 (2 release + sell_on + yearly_wage_rise)");
            Equal(1, intel0.Contract.Bonuses.Count, "Contract.Bonuses count == 1 (appearance_bonus)");
            Equal("appearance_bonus", intel0.Contract.Bonuses[0].Code, "Contract.Bonuses[0] == appearance_bonus");

            string intelJson = RamPhase3Helper.SerializePersonIntelJson(intel0);
            Check(intelJson.Contains("\"minReleaseFee\":22000000")
                && intelJson.Contains("\"clauses\":[")
                && intelJson.Contains("\"bonuses\":[{\"typeId\":32")
                && intelJson.Contains("\"releaseClauses\":[")
                && intelJson.Contains("\"code\":\"relegation_release\""),
                "SerializePersonIntelJson includes minReleaseFee, clauses, bonuses, and releaseClauses", intelJson);

            // ---- Verify ScanReleaseClausesInRam unfiltered (4 hits: p0 relegation 22M, p1 foreign 35M, p0 min_fee 50M, p2 ucl 12M) ----
            var refDate = new DateTime(2027, 7, 1, 0, 0, 0, DateTimeKind.Utc);
            var fullScan = engine.ScanReleaseClausesInRam(new RamReleaseClauseScanQuery { ReferenceDateUtc = refDate });
            Check(fullScan.Ok && string.IsNullOrEmpty(fullScan.Error), "ScanReleaseClausesInRam unfiltered succeeds", fullScan.Error);
            Equal(5, fullScan.ScannedPersons, "ScannedPersons == 5");
            Equal(4, fullScan.MatchedTotal, "MatchedTotal == 4 active release clauses");
            Equal(4, fullScan.Items.Count, "Items.Count == 4");

            // Verify exact PA desc / Fee asc sort order:
            // [0]: PA 185, Fee 22M (Joao Neves, relegation_release)
            // [1]: PA 185, Fee 35M (Zubimendi, min_fee_release_foreign)
            // [2]: PA 185, Fee 50M (Joao Neves, min_fee_release)
            // [3]: PA 160, Fee 12M (El Capitan, min_fee_release_main_cont)
            Equal("Joao Neves", fullScan.Items[0].Name, "Hit[0] First+Second name");
            Equal(22_000_000, fullScan.Items[0].ReleaseFee, "Hit[0] PA 185 lowest fee 22M first");
            Equal("relegation_release", fullScan.Items[0].ClauseCode, "Hit[0] clauseCode");
            Equal("Sporting CP", fullScan.Items[0].ClubName, "Hit[0] club full name");
            Equal(19, fullScan.Items[0].Age, "Hit[0] exact age == 19");
            Equal(43, fullScan.Items[0].Headroom, "Hit[0] headroom == 185-142 == 43");
            Equal(true, fullScan.Items[0].IsNewgen, "Hit[0] isNewgen == true");
            Equal(19, fullScan.Items[0].Professionalism, "Hit[0] professionalism == 19");
            Equal(17, fullScan.Items[0].Ambition, "Hit[0] ambition == 17");
            Equal(16, fullScan.Items[0].Consistency, "Hit[0] consistency == 16");
            Equal(17, fullScan.Items[0].ImportantMatches, "Hit[0] importantMatches == 17");
            Equal(5, fullScan.Items[0].InjuryProneness, "Hit[0] injuryProneness == 5");

            Equal("Zubimendi", fullScan.Items[1].Name, "Hit[1] CommonName takes priority over First+Second");
            Equal(35_000_000, fullScan.Items[1].ReleaseFee, "Hit[1] PA 185 second fee 35M");
            Equal("Real Sociedad", fullScan.Items[1].ClubName, "Hit[1] club short name resolved via TEAM* -> CLUB* indirection");
            Equal(720L, fullScan.Items[1].ClubUid, "Hit[1] ClubUid resolved via TEAM* -> CLUB*");
            Equal(11, fullScan.Items[1].ClubDbIndex, "Hit[1] ClubDbIndex resolved via TEAM* -> CLUB*");
            Equal(false, fullScan.Items[0].IsFemale, "Hit[0] Men's club isFemale == false");
            Equal(true, fullScan.Items[1].IsFemale, "Hit[1] Women's club (+0xB9==1) isFemale == true");

            // Also verify TryReadPersonIntelRam resolves TEAM* -> CLUB* indirection on contract!
            Check(engine.TryReadPersonIntelRam(1, 9001002, "p_9001002_db_1", out var intel1, out string intel1Err) && string.IsNullOrEmpty(intel1Err),
                "Phase 4 TryReadPersonIntelRam resolves TEAM* -> CLUB*", intel1Err);
            Check(intel1.Contract != null, "intel1 contract resolved");
            Equal(720L, intel1.Contract.ClubUid, "intel1 contract ClubUid resolved via TEAM* -> CLUB*");
            Equal(11, intel1.Contract.ClubDbIndex, "intel1 contract ClubDbIndex resolved via TEAM* -> CLUB*");

            Equal(50_000_000, fullScan.Items[2].ReleaseFee, "Hit[2] PA 185 third fee 50M");
            Equal("El Capitan", fullScan.Items[3].Name, "Hit[3] Nickname takes top priority");
            Equal(12_000_000, fullScan.Items[3].ReleaseFee, "Hit[3] PA 160 fee 12M last");

            // ---- Verify query filters: maxFee, minFee, minCa, minPa, maxAge, clauseType (code + numeric), newgenOnly, limit ----
            var qNewgen = engine.ScanReleaseClausesInRam(new RamReleaseClauseScanQuery
            {
                NewgenOnly = true,
                MaxFee = 30_000_000,
                MaxAge = 21,
                ReferenceDateUtc = refDate
            });
            Equal(1, qNewgen.Items.Count, "Newgen + maxFee 30M + maxAge 21 -> 1 hit (22M relegation)");
            Equal("relegation_release", qNewgen.Items[0].ClauseCode, "Filtered hit is relegation_release");

            var qByCode = engine.ScanReleaseClausesInRam(new RamReleaseClauseScanQuery
            {
                ClauseType = "min_fee_release_foreign",
                MinFee = 30_000_000,
                MinCa = 170,
                ReferenceDateUtc = refDate
            });
            Equal(1, qByCode.Items.Count, "clauseType by code 'min_fee_release_foreign' + minFee + minCa -> 1 hit");
            Equal(9001002L, qByCode.Items[0].Uid, "Matched Zubimendi");

            var qByNumeric = engine.ScanReleaseClausesInRam(new RamReleaseClauseScanQuery
            {
                ClauseType = "27",
                ReferenceDateUtc = refDate
            });
            Equal(1, qByNumeric.Items.Count, "clauseType by numeric typeId '27' -> 1 hit");
            Equal("min_fee_release_main_cont", qByNumeric.Items[0].ClauseCode, "Numeric 27 resolved to min_fee_release_main_cont");

            var qLimited = engine.ScanReleaseClausesInRam(new RamReleaseClauseScanQuery
            {
                MinPa = 160,
                Limit = 2,
                ReferenceDateUtc = refDate
            });
            Equal(4, qLimited.MatchedTotal, "MatchedTotal tracks full pre-cap count == 4");
            Equal(2, qLimited.Items.Count, "Items capped at Limit == 2");

            // ---- Verify SerializeReleaseClausesJson exact schema ----
            string scanJson = RamPhase4ClauseHelper.SerializeReleaseClausesJson(qLimited);
            Check(scanJson.Contains("\"ok\":true")
                && scanJson.Contains("\"source\":\"ram\"")
                && scanJson.Contains("\"scannedPersons\":5")
                && scanJson.Contains("\"matchedTotal\":4")
                && scanJson.Contains("\"count\":2")
                && scanJson.Contains("\"clubName\":\"Sporting CP\"")
                && scanJson.Contains("\"clauseTypeId\":1")
                && scanJson.Contains("\"clauseCode\":\"relegation_release\"")
                && scanJson.Contains("\"releaseFee\":22000000")
                && scanJson.Contains("\"professionalism\":19")
                && scanJson.Contains("\"injuryProneness\":5"),
                "SerializeReleaseClausesJson matches RamReleaseClausesResponse schema", scanJson);

            // ---- Verify FilterSortAndCapHits pure helper ----
            var pureFiltered = RamPhase4ClauseHelper.FilterSortAndCapHits(
                fullScan.Items,
                new RamReleaseClauseScanQuery { MinFee = 20_000_000, MaxFee = 40_000_000, Limit = 1 },
                out int pureMatched);
            Equal(2, pureMatched, "Pure FilterSortAndCapHits matchedTotal == 2 (22M & 35M)");
            Equal(1, pureFiltered.Count, "Pure FilterSortAndCapHits capped to 1");
            Equal(22_000_000, pureFiltered[0].ReleaseFee, "Pure sort puts 22M ahead of 35M at equal PA");

            // ---- Verify corrupted / unreadable contract vector fails safely with ZERO writes ----
            Check(!RamPhase4ClauseHelper.TryReadContractEntries(mem, new IntPtr(0x7FFF00005555L), 64, out _, out _, out _, out _),
                "Unreadable contract pointer returns false safely");
            Equal(writesBefore, mem.WriteOps, "All Phase 4 readers and scanners performed ZERO RAM writes");
        }

        private static void TestRamNationClubsScanner()
        {
            Equal("male", RamPhase4ClauseHelper.NormalizeGenderFilter("MALE"), "NormalizeGenderFilter male");
            Equal("female", RamPhase4ClauseHelper.NormalizeGenderFilter("women"), "NormalizeGenderFilter female");
            Equal("all", RamPhase4ClauseHelper.NormalizeGenderFilter(""), "NormalizeGenderFilter default all");
            Equal(60, RamPhase4ClauseHelper.ClampNationClubsLimit(0), "ClampNationClubsLimit default 60");
            Equal(200, RamPhase4ClauseHelper.ClampNationClubsLimit(999), "ClampNationClubsLimit max 200");

            var mem = new SyntheticRamAccessor();
            long modBase = 0x180000000L;
            mem.Allocate(modBase, 0x20000, readOnly: true);
            long heap = 0x220000000L;
            mem.Allocate(heap, 0x60000, readOnly: false);

            var layout = new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)modBase,
                SizeOfImage = 0x20000,
                DatabaseInstanceRva = 0x1000,
                ClubTableOffset = 0x20,
                ClubTableVecOffset = 0x10,
                ClubDbTableVtableRva = 0x2100,
                ClubTypeDescRva = 0x3100,
                NationTypeDescRva = 0x3200,
                ClubFinanceTypeDescRva = 0x3300
            };

            long clubVt = modBase + 0x5000, clubCol = modBase + 0x5100;
            mem.PutInt32(new IntPtr(clubCol + 0), 1);
            mem.PutInt32(new IntPtr(clubCol + 12), (int)layout.ClubTypeDescRva);
            mem.PutInt64(new IntPtr(clubVt - 8), clubCol);

            long natVt = modBase + 0x5200, natCol = modBase + 0x5300;
            mem.PutInt32(new IntPtr(natCol + 0), 1);
            mem.PutInt32(new IntPtr(natCol + 12), (int)layout.NationTypeDescRva);
            mem.PutInt64(new IntPtr(natVt - 8), natCol);

            long finVt = modBase + 0x5400, finCol = modBase + 0x5500;
            mem.PutInt32(new IntPtr(finCol + 0), 1);
            mem.PutInt32(new IntPtr(finCol + 12), (int)layout.ClubFinanceTypeDescRva);
            mem.PutInt64(new IntPtr(finVt - 8), finCol);

            long nextHeap = heap + 0x1000;
            long Alloc(int size)
            {
                long p = nextHeap;
                nextHeap += (size + 0xF) & ~0xFL;
                return p;
            }
            void WriteSiStr(long ptrSlot, string s)
            {
                if (string.IsNullOrEmpty(s)) return;
                byte[] utf8 = System.Text.Encoding.UTF8.GetBytes(s);
                long bufBase = Alloc(utf8.Length + 16);
                mem.PutInt32(new IntPtr(bufBase), 1);
                mem.PutInt32(new IntPtr(bufBase + 4), utf8.Length);
                for (int k = 0; k < utf8.Length; k++)
                    mem.PutByteRaw(new IntPtr(bufBase + 8 + k), utf8[k]);
                mem.PutByteRaw(new IntPtr(bufBase + 8 + utf8.Length), 0);
                mem.PutInt64(new IntPtr(ptrSlot), bufBase + 4);
            }

            // Two nations: Vietnam (UID 145) & Argentina (UID 1649)
            long natVn = Alloc(0x40);
            mem.PutInt64(new IntPtr(natVn), natVt);
            mem.PutInt32(new IntPtr(natVn + 0x08), 10);
            mem.PutInt32(new IntPtr(natVn + 0x0C), 145);

            long natArg = Alloc(0x40);
            mem.PutInt64(new IntPtr(natArg), natVt);
            mem.PutInt32(new IntPtr(natArg + 0x08), 11);
            mem.PutInt32(new IntPtr(natArg + 0x0C), 1649);

            long MakeClub(int dbIdx, long uid, string fullName, string shortName, long natPtr, bool isFemale, short mainRep, short worldRep, int balance, int tb, int wb, sbyte trn, sbyte yth, sbyte jc, sbyte yr)
            {
                long c = Alloc(0x200);
                mem.PutInt64(new IntPtr(c), clubVt);
                mem.PutInt32(new IntPtr(c + 0x08), dbIdx);
                mem.PutInt32(new IntPtr(c + 0x0C), (int)uid);
                mem.WriteByte(new IntPtr(c + RamPhase3Offsets.ClubGenderByteOffset), (byte)(isFemale ? 1 : 0));
                WriteSiStr(c + RamPhase4ClauseOffsets.ClubFullNamePtrOffset, fullName);
                WriteSiStr(c + RamPhase4ClauseOffsets.ClubShortNamePtrOffset, shortName);
                mem.PutInt64(new IntPtr(c + RamPhase4ClauseOffsets.ClubNationPtrOffset), natPtr);
                mem.WriteInt16(new IntPtr(c + RamPhase3Offsets.ClubWorldReputationOffset), worldRep);

                if (mainRep > 0)
                {
                    long team = Alloc(0x100);
                    mem.WriteInt16(new IntPtr(team + ExtendedRamFieldRegistry.TeamReputationOffset), mainRep);
                    long tVec = Alloc(16);
                    mem.PutInt64(new IntPtr(tVec), team);
                    mem.PutInt64(new IntPtr(c + ExtendedRamFieldRegistry.EntityTeamsVecBeginOffset), tVec);
                    mem.PutInt64(new IntPtr(c + ExtendedRamFieldRegistry.EntityTeamsVecEndOffset), tVec + 8);
                }

                long fin = Alloc(0x900);
                mem.PutInt64(new IntPtr(fin), finVt);
                mem.PutInt32(new IntPtr(fin + RamPhase3Offsets.ClubBalanceOffset), balance);
                mem.PutInt32(new IntPtr(fin + RamPhase3Offsets.ClubTransferBudgetOffset), tb);
                mem.PutInt32(new IntPtr(fin + RamPhase3Offsets.ClubWageBudgetOffset), wb);
                mem.PutInt64(new IntPtr(c + ExtendedRamFieldRegistry.ClubFinancePtrOffset), fin);

                long extra = Alloc(0x160);
                mem.WriteByte(new IntPtr(extra + RamPhase3Offsets.ClubTrainingFacilitiesOffset), (byte)trn);
                mem.WriteByte(new IntPtr(extra + RamPhase3Offsets.ClubYouthFacilitiesOffset), (byte)yth);
                mem.WriteByte(new IntPtr(extra + RamPhase3Offsets.ClubJuniorCoachingOffset), (byte)jc);
                mem.WriteByte(new IntPtr(extra + RamPhase3Offsets.ClubYouthRecruitmentOffset), (byte)yr);
                mem.PutInt64(new IntPtr(c + ExtendedRamFieldRegistry.ClubExtraPtrOffset), extra);
                return c;
            }

            long c0 = MakeClub(0, 8801, "Club Atlético River Plate", "River Plate", natArg, false, 7800, 7700, 30_000_000, 10_000_000, 200_000, 16, 17, 18, 17);
            long c1 = MakeClub(1, 5601, "Hà Nội FC", "Hà Nội", natVn, false, 4500, 4400, 2_500_000, 800_000, 35_000, 11, 12, 13, 12);
            long c2 = MakeClub(2, 5602, "Công An Hà Nội", "CAHN", natVn, false, 4900, 4800, 4_200_000, 1_500_000, 50_000, 12, 10, 11, 11);
            long c3 = MakeClub(3, 5603, "TP.HCM Nữ", "TP.HCM W", natVn, true, 0, 3100, 900_000, 150_000, 12_000, 9, 10, 11, 10);

            long clubTable = heap + 0x100, clubVec = heap + 0x200, clubArr = heap + 0x300;
            mem.PutInt64(new IntPtr(modBase + layout.DatabaseInstanceRva + layout.ClubTableOffset), clubTable);
            mem.PutInt64(new IntPtr(clubTable), modBase + layout.ClubDbTableVtableRva);
            mem.PutInt64(new IntPtr(clubTable + layout.ClubTableVecOffset), clubVec);
            mem.PutInt64(new IntPtr(clubVec), clubArr);
            mem.PutInt64(new IntPtr(clubVec + 8), clubArr + 32);
            mem.PutInt64(new IntPtr(clubArr + 0), c0);
            mem.PutInt64(new IntPtr(clubArr + 8), c1);
            mem.PutInt64(new IntPtr(clubArr + 16), c2);
            mem.PutInt64(new IntPtr(clubArr + 24), c3);

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(modBase), layout);
            int writesBefore = mem.WriteOps;

            // Scan Vietnam (all genders) -> must exclude River Plate (Argentina) & sort by Reputation desc!
            var vnAll = engine.ScanNationClubsInRam(145, "all", 60);
            Check(vnAll.Ok && string.IsNullOrEmpty(vnAll.Error), "ScanNationClubsInRam Vietnam succeeds", vnAll.Error);
            Equal(4, vnAll.ScannedClubs, "ScannedClubs == 4");
            Equal(3, vnAll.TotalMatched, "Vietnam has 3 total clubs (River Plate excluded)");
            Equal(2, vnAll.MaleCount, "Vietnam MaleCount == 2");
            Equal(1, vnAll.FemaleCount, "Vietnam FemaleCount == 1");
            Equal("Công An Hà Nội", vnAll.Clubs[0].Name, "Highest reputation Vietnam club first (4900)");
            Equal(4900, vnAll.Clubs[0].Reputation, "Club[0] Reputation from MainTeamPtr == 4900");
            Equal(4_200_000, vnAll.Clubs[0].Balance ?? 0, "Club[0] Balance hydrated");
            Equal(12, vnAll.Clubs[0].TrainingFacilities ?? 0, "Club[0] TrainingFacilities hydrated");
            Equal("Hà Nội FC", vnAll.Clubs[1].Name, "Second Vietnam club is Hà Nội FC (4500)");
            Equal("TP.HCM Nữ", vnAll.Clubs[2].Name, "Third Vietnam club is TP.HCM Nữ (worldRep fallback 3100)");
            Equal(true, vnAll.Clubs[2].IsFemale, "Club[2] isFemale == true");
            Equal(3100, vnAll.Clubs[2].Reputation, "Club[2] Reputation falls back to WorldReputation 3100");

            // Gender filters preserve total maleCount/femaleCount while filtering clubs list
            var vnMale = engine.ScanNationClubsInRam(145, "male", 60);
            Equal(2, vnMale.Clubs.Count, "gender=male returns 2 men's clubs");
            Equal(1, vnMale.FemaleCount, "gender=male still reports femaleCount == 1");
            var vnFemale = engine.ScanNationClubsInRam(145, "female", 60);
            Equal(1, vnFemale.Clubs.Count, "gender=female returns 1 women's club");
            Equal("TP.HCM Nữ", vnFemale.Clubs[0].Name, "gender=female matches TP.HCM Nữ");

            // Limit capping
            var vnCap = engine.ScanNationClubsInRam(145, "all", 1);
            Equal(3, vnCap.TotalMatched, "TotalMatched tracks pre-cap count == 3");
            Equal(1, vnCap.Clubs.Count, "Limit=1 caps returned Clubs to 1");

            // JSON serialization schema check
            string json = RamPhase4ClauseHelper.SerializeNationClubsJson(vnAll);
            Check(json.Contains("\"ok\":true")
                && json.Contains("\"nationUid\":145")
                && json.Contains("\"maleCount\":2")
                && json.Contains("\"femaleCount\":1")
                && json.Contains("\"trainingFacilities\":12")
                && json.Contains("\"isFemale\":true")
                && !json.Contains("River Plate"),
                "SerializeNationClubsJson emits valid schema and excludes foreign clubs", json);

            Equal(writesBefore, mem.WriteOps, "ScanNationClubsInRam performed ZERO RAM writes");
        }

        private static void TestPartnershipsTargetIndexAndStaleGuard()
        {
            Check(BridgeController.IsNativeReadEndpointPath("/api/partnerships"), "/api/partnerships is Native read gated");

            var mem = new SyntheticRamAccessor();
            const long ModBase = 0x140000000L;
            const uint DbRva = 0x10000u;
            const int PersonTblOff = 0x80;
            const int VecOff = 0x10;
            const uint PersonTblVtRva = 0x2000u;
            const uint HumanNonPlayerTdRva = 0x3300u;
            const uint PlayerVtRva = 0x4000u;

            mem.Allocate(ModBase, 0x20000, readOnly: true);
            long tblPtr = 0x20000000L;
            mem.Allocate(tblPtr, 0x200);
            long vecObj = 0x20001000L;
            mem.Allocate(vecObj, 0x100);
            long arrPtr = 0x20002000L;
            mem.Allocate(arrPtr, 0x100);

            mem.PutInt64(new IntPtr(ModBase + DbRva + PersonTblOff), tblPtr);
            mem.PutInt64(new IntPtr(tblPtr), ModBase + PersonTblVtRva);
            mem.PutInt64(new IntPtr(tblPtr + VecOff), vecObj);
            mem.PutInt64(new IntPtr(vecObj), arrPtr);
            mem.PutInt64(new IntPtr(vecObj + 8), arrPtr + 3 * 8);

            // RTTI metadata for HumanNonPlayer (subObjOffset = 0xF8)
            var hmCol = mem.Allocate(0x21020000L, 32);
            var hmVtMeta = mem.Allocate(0x21021000L, 32);
            mem.PutInt32(hmCol, 1);
            mem.PutInt32(new IntPtr(hmCol.ToInt64() + 4), 0xF8);
            mem.PutInt32(new IntPtr(hmCol.ToInt64() + 12), (int)HumanNonPlayerTdRva);
            mem.PutInt64(hmVtMeta, hmCol.ToInt64());

            // dbIdx=0: HumanNonPlayer manager (uid=777001), fullObj size >= 0x340 for partnership vector at +0x308
            var mgrFull = mem.Allocate(0x32000000L, 0x400);
            var mgrPer = new IntPtr(mgrFull.ToInt64() + 0xF8);
            mem.PutInt64(mgrPer, hmVtMeta.ToInt64() + 8);
            mem.PutInt32(new IntPtr(mgrPer.ToInt64() + 0x08), 0);
            mem.PutInt32(new IntPtr(mgrPer.ToInt64() + 0x0C), 777001);

            // dbIdx=1 & dbIdx=2: Two players (uid=100101, 100202)
            var p1 = mem.Allocate(0x33000000L, 0x40);
            mem.PutInt64(p1, ModBase + PlayerVtRva);
            mem.PutInt32(new IntPtr(p1.ToInt64() + 0x08), 1);
            mem.PutInt32(new IntPtr(p1.ToInt64() + 0x0C), 100101);

            var p2 = mem.Allocate(0x33001000L, 0x40);
            mem.PutInt64(p2, ModBase + PlayerVtRva);
            mem.PutInt32(new IntPtr(p2.ToInt64() + 0x08), 2);
            mem.PutInt32(new IntPtr(p2.ToInt64() + 0x0C), 100202);

            mem.PutInt64(new IntPtr(arrPtr + 0), mgrPer.ToInt64());
            mem.PutInt64(new IntPtr(arrPtr + 8), p1.ToInt64());
            mem.PutInt64(new IntPtr(arrPtr + 16), p2.ToInt64());

            // Two duplicate-pair role-variant PARTNERSHIP records for (100101, 100202) at vector index 0 and 1
            var rec0 = mem.Allocate(0x34000000L, 40);
            mem.PutInt64(rec0, p1.ToInt64());
            mem.PutInt64(new IntPtr(rec0.ToInt64() + 8), p2.ToInt64());
            mem.PutInt16Raw(new IntPtr(rec0.ToInt64() + 0x10 + 0), 951);   // role 1
            mem.PutInt16Raw(new IntPtr(rec0.ToInt64() + 0x10 + 2), 454);   // role 2
            mem.PutInt16Raw(new IntPtr(rec0.ToInt64() + 0x10 + 4), 11554); // score
            mem.PutInt16Raw(new IntPtr(rec0.ToInt64() + 0x10 + 6), 42);    // games

            var rec1 = mem.Allocate(0x34001000L, 40);
            mem.PutInt64(rec1, p1.ToInt64());
            mem.PutInt64(new IntPtr(rec1.ToInt64() + 8), p2.ToInt64());
            mem.PutInt16Raw(new IntPtr(rec1.ToInt64() + 0x10 + 0), 6455);  // alternate role 1
            mem.PutInt16Raw(new IntPtr(rec1.ToInt64() + 0x10 + 2), 454);   // role 2
            mem.PutInt16Raw(new IntPtr(rec1.ToInt64() + 0x10 + 4), 218);   // score
            mem.PutInt16Raw(new IntPtr(rec1.ToInt64() + 0x10 + 6), 3);     // games

            var pVecData = mem.Allocate(0x34002000L, 32);
            mem.PutInt64(pVecData, rec0.ToInt64());
            mem.PutInt64(new IntPtr(pVecData.ToInt64() + 8), rec1.ToInt64());

            long pVecSlot = mgrFull.ToInt64() + HybridRamEngine.PartnershipVectorOffset;
            mem.PutInt64(new IntPtr(pVecSlot), pVecData.ToInt64());
            mem.PutInt64(new IntPtr(pVecSlot + 8), pVecData.ToInt64() + 16);
            mem.PutInt64(new IntPtr(pVecSlot + 16), pVecData.ToInt64() + 32);

            var engine = new HybridRamEngine(mem);
            engine.InjectResolvedLayoutForTests(new IntPtr(ModBase), new ResolvedGamePluginLayout
            {
                IsValid = true,
                ImageBase = (ulong)ModBase,
                DatabaseInstanceRva = DbRva,
                PersonTableOffset = PersonTblOff,
                PersonTableVecOffset = VecOff,
                PersonDbTableVtableRva = PersonTblVtRva,
                HumanNonPlayerTypeDescRva = HumanNonPlayerTdRva
            });
            engine.RamWritesDisabled = false;

            // 1. Read both role variants
            Check(engine.TryReadPartnerships(777001, out var readRecs, out string readErr) && string.IsNullOrEmpty(readErr),
                "TryReadPartnerships reads both role variants", readErr);
            Equal(2, readRecs.Count, "TryReadPartnerships returns 2 records for duplicate pair");
            Equal(42, (int)readRecs[0].Fields[3], "Record 0 games == 42");
            Equal(3, (int)readRecs[1].Fields[3], "Record 1 games == 3");

            // 2. Write specifically to targetIndex=1 -> must update rec1 ONLY and leave rec0 untouched!
            var patch = new Dictionary<int, int> { { 2, 12000 }, { 3, 50 } };
            Check(engine.TryWritePartnership(777001, 100101, 100202, patch, out var updated, out string wErr, targetIndex: 1),
                "TryWritePartnership with targetIndex=1 succeeds", wErr);
            Equal(1, updated.Index, "Updated record index == 1");
            Equal(12000, (int)mem.ReadInt16(new IntPtr(rec1.ToInt64() + 0x10 + 4)), "rec1 score updated to 12000");
            Equal(50, (int)mem.ReadInt16(new IntPtr(rec1.ToInt64() + 0x10 + 6)), "rec1 games updated to 50");
            Equal(11554, (int)mem.ReadInt16(new IntPtr(rec0.ToInt64() + 0x10 + 4)), "rec0 score untouched");
            Equal(42, (int)mem.ReadInt16(new IntPtr(rec0.ToInt64() + 0x10 + 6)), "rec0 games untouched");

            // 3. Stale targetIndex=5 must fail with partnership_index_stale and write 0 bytes!
            int writesBeforeStale = mem.WriteOps;
            Check(!engine.TryWritePartnership(777001, 100101, 100202, patch, out _, out string staleErr, targetIndex: 5)
                && staleErr == "partnership_index_stale",
                "Stale targetIndex fails with partnership_index_stale", staleErr);
            Equal(writesBeforeStale, mem.WriteOps, "Stale targetIndex performs 0 RAM writes");

            // 4. Corrupt/retired PERSON* in record 0 MUST be skipped gracefully instead of wiping record 1!
            mem.PutInt64(rec0, 0);
            Check(engine.TryReadPartnerships(777001, out var resilientRecs, out string resErr) && string.IsNullOrEmpty(resErr),
                "TryReadPartnerships skips corrupt record instead of failing all", resErr);
            Equal(1, resilientRecs.Count, "Remaining valid partnership record survives corrupt sibling");
            Equal(1, resilientRecs[0].Index, "Surviving valid record preserves original vector index 1");
        }

        private static void TestAutoSimHelperAndSafety()
        {
            Check(BridgeController.IsNativeReadEndpointPath("/api/sim/state"), "/api/sim/state is Native read gated");
            Check(!BridgeController.IsNativeReadEndpointPath("/api/sim/continue"), "/api/sim/continue is not a read endpoint");

            // Default config: all Pre-Match Buffs MUST default to false!
            var defCfg = AutoSimHelper.ParseConfig(new Dictionary<string, string>(), "2026-11-01");
            Equal("autopilot", defCfg.Mode, "Default mode is autopilot");
            Equal("fix_unavailable", defCfg.LineupStrategy, "Default lineupStrategy is fix_unavailable");
            Check(!defCfg.BuffHealTeam && !defCfg.BuffMaxFitness && !defCfg.BuffRemoveBans && !defCfg.BuffMaxMorale,
                "All Pre-Match Studio Buffs default to OFF");

            // Days & milestone date derivation
            var daysCfg = AutoSimHelper.ParseConfig(new Dictionary<string, string>
            {
                ["stopMode"] = "days",
                ["targetDays"] = "14",
                ["buffHealTeam"] = "true",
                ["keyPlayerMinCa"] = "999"
            }, "2026-11-01");
            Equal("2026-11-15", daysCfg.TargetDate, "Days mode computes TargetDate +14 days");
            Check(daysCfg.BuffHealTeam, "buffHealTeam parses true");
            Equal(200, daysCfg.KeyPlayerMinCa, "keyPlayerMinCa clamps to 200");

            var winCfg = AutoSimHelper.ParseConfig(new Dictionary<string, string> { ["stopMode"] = "transfer_window" }, "2026-11-01");
            Equal("2027-02-01", winCfg.TargetDate, "Winter transfer window milestone from Nov 2026 -> 2027-02-01");
            var eosCfg = AutoSimHelper.ParseConfig(new Dictionary<string, string> { ["stopMode"] = "end_of_season" }, "2026-11-01");
            Equal("2027-06-01", eosCfg.TargetDate, "End-of-season milestone from Nov 2026 -> 2027-06-01");

            // ISO date comparisons
            Check(AutoSimHelper.IsDateAtOrPast("2026-11-15", "2026-11-15"), "Equal ISO date is at-or-past");
            Check(AutoSimHelper.IsDateAtOrPast("2026-11-16", "2026-11-15"), "Later ISO date is at-or-past");
            Check(!AutoSimHelper.IsDateAtOrPast("2026-11-14", "2026-11-15"), "Earlier ISO date is not at-or-past");
            Equal(14, AutoSimHelper.DaysBetweenIso("2026-11-01", "2026-11-15"), "DaysBetweenIso == 14");

            // State classification (Vietnamese + English)
            Equal("holiday", AutoSimHelper.ClassifyFlowState("OnHoliday", "", "", false, false, false, false, true, false, 0), "Classifies holiday");
            Equal("processing", AutoSimHelper.ClassifyFlowState("Processing", "", "", false, false, true, false, false, false, 0), "Classifies processing");
            Equal("press_conference", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Mời tham dự Họp báo trước trận", true, false, false, false, false, false, 0), "Classifies Vietnamese press conference");
            Equal("squad_numbers", AutoSimHelper.ClassifyFlowState("SquadNumbers", "", "", true, false, false, false, false, false, 2), "Classifies SquadNumbers state");
            Equal("squad_registration", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Đăng ký đội hình UEFA Champions League", true, false, false, false, false, true, 0), "Classifies squad registration");
            Equal("submit_team", AutoSimHelper.ClassifyFlowState("SubmitTeam", "Nộp đội hình", "", false, true, false, false, false, false, 0), "Classifies SubmitTeam");
            Equal("cup_draw", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Bốc thăm vòng bảng Cúp C1", true, false, false, false, false, false, 0), "Classifies cup draw");
            Equal("youth_intake", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Lò đào tạo trẻ: ứng viên trẻ mới", true, false, false, false, false, false, 0), "Classifies youth intake");
            Equal("transfer_offer", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Đề nghị chuyển nhượng cho Bellingham", true, false, false, false, false, false, 0), "Classifies transfer offer");
            Equal("forced_screen", AutoSimHelper.ClassifyFlowState("NewsAggregator", "", "", false, false, false, false, false, false, 0), "Classifies forced screen");
            Equal("post_match", AutoSimHelper.ClassifyFlowState("PostMatchReaction", "", "", false, false, false, false, false, false, 0), "Classifies post match");
            Equal("unknown_must_respond", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Vấn đề lạ không xác định", true, false, false, false, false, false, 0), "Classifies unknown must respond");
            Equal("can_continue", AutoSimHelper.ClassifyFlowState("Messages", "Tiếp tục", "", false, false, false, false, false, false, 0), "Classifies Messages without immediate task as can_continue");

            // Forced screen mapping
            Check(AutoSimHelper.TryGetForcedScreenEvent("CompetitionHub", out var fEv) && fEv == InteropEventIDs.EventFmxRemoveCompetitionHubForcedScreen,
                "Maps CompetitionHub forced screen event");
            Check(!AutoSimHelper.TryGetForcedScreenEvent("CanContinue", out _), "CanContinue is not a forced screen");
            Equal("Lịch thi đấu Hôm nay", AutoSimHelper.FormatForcedScreenLabel("Fixtures"), "Formats Fixtures screen label in Vietnamese");
            Equal("Tổng hợp Tin tức", AutoSimHelper.FormatForcedScreenLabel("NewsAggregator"), "Formats NewsAggregator screen label in Vietnamese");

            // Exhaustive 46/46 ContinueFlowState coverage audit
            Equal("no_human_manager", AutoSimHelper.ClassifyFlowState("NeedHumanManager", "", "", false, false, false, false, false, false, 0), "Classifies NeedHumanManager");
            Equal("no_human_manager", AutoSimHelper.ClassifyFlowState("AddingHumanManager", "", "", false, false, false, false, false, false, 0), "Classifies AddingHumanManager");
            Equal("disabled", AutoSimHelper.ClassifyFlowState("Disabled", "", "", false, false, false, false, false, false, 0), "Classifies Disabled");
            Equal("penalty_takers", AutoSimHelper.ClassifyFlowState("PenaltyTakers", "", "", false, false, false, false, false, false, 0), "Classifies PenaltyTakers");
            Equal("processing", AutoSimHelper.ClassifyFlowState("NeedHumanManagerAndSaving", "", "", false, false, false, false, false, false, 0), "Classifies NeedHumanManagerAndSaving");
            Equal("forced_screen", AutoSimHelper.ClassifyFlowState("AttendMatch", "", "", false, false, false, false, false, false, 0), "Classifies AttendMatch");
            Equal("submit_team", AutoSimHelper.ClassifyFlowState("Tactics", "", "", false, false, false, false, false, false, 0, true), "Matchday Tactics with canConfirmTeamSelection classified as submit_team");
            Equal("injury_treatment", AutoSimHelper.ClassifyFlowState("NeedAction", "Xử lý chấn thương", "Amad chấn thương", false, false, false, false, false, false, 0), "Classifies Vietnamese injury treatment");
            Equal("injury_treatment", AutoSimHelper.ClassifyFlowState("NeedAction", "Treat Injury", "Saka Injured", true, false, false, false, false, false, 0), "Classifies English injury treatment");
            var injBtns = new[]
            {
                "Giao cho chuyên viên vật lý trị liệu (Miễn phí) Nghỉ 3 đến 4 tuần",
                "Tiêm thuốc (£850) Có thể ra sân ở trận tới",
            };
            Equal(0, AutoSimHelper.SelectInjuryTreatmentButtonIndex(injBtns, "physio"), "physio selects Physio button");
            Equal(0, AutoSimHelper.SelectInjuryTreatmentButtonIndex(injBtns, "specialist"), "specialist falls back safely to Physio when no Specialist option");
            Equal(1, AutoSimHelper.SelectInjuryTreatmentButtonIndex(injBtns, "injection"), "injection selects Injection button");
            Equal(-1, AutoSimHelper.SelectInjuryTreatmentButtonIndex(injBtns, "pause"), "pause returns -1");
            var severeBtns = new[]
            {
                "Send to Physio (Free) 6-8 weeks",
                "Send to Specialist (£3,500) 4-5 weeks",
                "Give Protective Injection (£850) Play next match",
            };
            Equal(1, AutoSimHelper.SelectInjuryTreatmentButtonIndex(severeBtns, "specialist"), "specialist selects Specialist on severe injury");
            Equal(0, AutoSimHelper.SelectInjuryTreatmentButtonIndex(severeBtns, "physio"), "physio selects Physio on severe injury");
            Equal("Xử lý chấn thương", AutoSimHelper.PickBestWaitingTitle("", "Xử lý chấn thương", "Cần phản hồi", "NeedAction"), "PickBestWaitingTitle prefers specific ContinueButtonText over generic Cần phản hồi");
            Equal("Amad chấn thương", AutoSimHelper.PickBestWaitingTitle("Amad chấn thương", "Xử lý chấn thương", "Cần phản hồi", "NeedAction"), "PickBestWaitingTitle prefers NewsTitleString first");
            var all46States = new[]
            {
                "CanContinue","NeedAction","NeedHumanManager","PressConference","Tactics","TeamNews","TeamTalk",
                "TunnelInterview","Processing","Disabled","Match","Waiting","Saving","OnHoliday","StepOntoThePitch",
                "WarmUp","SecondHalf","ExtraTime","Penalties","LatestScores","Portal","NeedHumanManagerAndSaving",
                "AddingHumanManager","PostMatchReaction","SubmitTeam","Fixtures","Results","NewsAggregator",
                "FullTimeTeamTalk","MatchLoading","LeaveMatch","SquadNumbers","Messages","NextUnreadMessage",
                "PenaltyTakers","FullTimeMatchReport","Training","CompetitionHub","TransferHub","ManagerVacancies",
                "AroundTheWorld","NewsForYou","CompetitionOverview","DataHub","YouthSetup","AttendMatch"
            };
            Equal(46, all46States.Length, "Audits all 46 FM27 ContinueFlowState enum values");
            foreach (var stName in all46States)
            {
                string cls = AutoSimHelper.ClassifyFlowState(stName, "", "", false, false, false, false, false, false, 0);
                Check(!string.IsNullOrEmpty(cls), $"ContinueFlowState '{stName}' maps to non-empty kind ({cls})");
            }

            // Lineup event resolution
            var fixEvs = AutoSimHelper.ResolveLineupEvents("fix_unavailable", false);
            Equal(2, fixEvs.Length, "fix_unavailable emits 2 events");
            Check(fixEvs[0] == InteropEventIDs.EventFmxClearUnavailable && fixEvs[1] == InteropEventIDs.EventFmxQuickPickUnpickedOnly,
                "fix_unavailable runs ClearUnavailable then QuickPickUnpickedOnly");
            Equal(0, AutoSimHelper.ResolveLineupEvents("keep", false).Length, "keep emits 0 lineup events");
            Check(AutoSimHelper.ResolveLineupEvents("smart_opponent", true)[0] == InteropEventIDs.EventFmxQuickPickEntireTeam,
                "smart_opponent picks Best Available XI (EventFmxQuickPickEntireTeam) for big matches");
            Check(AutoSimHelper.ResolveLineupEvents("smart_opponent", false)[0] == InteropEventIDs.EventFmxQuickPickRotatedSlight,
                "smart_opponent rotates slightly for non-big matches");

            // Big match detection & holiday mapping & detail levels
            Check(AutoSimHelper.IsBigMatch("UEFA Champions League", "Porto"), "UCL detected as big match");
            Check(AutoSimHelper.IsBigMatch("Premier League", "Liverpool"), "Liverpool detected as big match");
            Check(!AutoSimHelper.IsBigMatch("Carabao Cup", "Plymouth"), "Lower cup vs Plymouth not big match");
            Check(AutoSimHelper.TryMapHolidayReturnType("next_match_squad", out int rt5) && rt5 == 5, "Maps next_match_squad -> 5");
            Check(AutoSimHelper.TryMapHolidayReturnType("on_date", out int rt4) && rt4 == 4, "Maps on_date -> 4");
            Equal(1, AutoSimHelper.ClampDetailLevel(0), "ClampDetailLevel min 1");
            Equal(5, AutoSimHelper.ClampDetailLevel(9), "ClampDetailLevel max 5");
            Check(AutoSimHelper.BuildConfigJson(defCfg).Contains("\"mode\":\"autopilot\""), "BuildConfigJson serializes mode");

            // Strict StopMode precedence (stale targetDate must NOT override days/milestones/matches/next_match!)
            var daysWithStale = AutoSimHelper.ParseConfig(new Dictionary<string, string>
            {
                ["stopMode"] = "days",
                ["targetDays"] = "10",
                ["targetDate"] = "2025-01-01"
            }, "2026-11-01");
            Equal("2026-11-11", daysWithStale.TargetDate, "Days mode ignores stale targetDate");

            var eosWithStale = AutoSimHelper.ParseConfig(new Dictionary<string, string>
            {
                ["stopMode"] = "end_of_season",
                ["targetDate"] = "2025-01-01"
            }, "2026-11-01");
            Equal("2027-06-01", eosWithStale.TargetDate, "end_of_season ignores stale targetDate");

            var winWithStale = AutoSimHelper.ParseConfig(new Dictionary<string, string>
            {
                ["stopMode"] = "transfer_window",
                ["targetDate"] = "2025-01-01"
            }, "2026-11-01");
            Equal("2027-02-01", winWithStale.TargetDate, "transfer_window ignores stale targetDate");

            var matchWithStale = AutoSimHelper.ParseConfig(new Dictionary<string, string>
            {
                ["stopMode"] = "matches",
                ["targetMatches"] = "3",
                ["targetDate"] = "2025-01-01"
            }, "2026-11-01");
            Equal("", matchWithStale.TargetDate, "matches mode clears stale targetDate");

            var dateExplicit = AutoSimHelper.ParseConfig(new Dictionary<string, string>
            {
                ["stopMode"] = "date",
                ["targetDate"] = "2026-12-25"
            }, "2026-11-01");
            Equal("2026-12-25", dateExplicit.TargetDate, "date mode preserves explicit targetDate");

            // Form code mapping & trailing loss streak counter
            Equal("W", AutoSimHelper.MapFormCode(3), "MapFormCode(3) == W");
            Equal("D", AutoSimHelper.MapFormCode(1), "MapFormCode(1) == D");
            Equal("L", AutoSimHelper.MapFormCode(0), "MapFormCode(0) == L");
            Equal("", AutoSimHelper.MapFormCode(99), "MapFormCode(99) == empty");
            Equal(3, AutoSimHelper.CountTrailingLosses(new[] { "W", "D", "L", "L", "L" }), "CountTrailingLosses == 3");
            Equal(0, AutoSimHelper.CountTrailingLosses(new[] { "L", "L", "W" }), "CountTrailingLosses resets after W");
            Equal(2, AutoSimHelper.CountTrailingLosses(new[] { "L", "L" }), "CountTrailingLosses == 2");

            // Read-Only safety: Stop/Pause/Exit Holiday/Clear Logs remain allowed while Start/Continue stay mutating
            Check(!BridgeController.IsMutatingEndpointPath("/api/sim/autopilot/stop"), "autopilot/stop allowed in Read-Only Lock");
            Check(!BridgeController.IsMutatingEndpointPath("/api/sim/autopilot/pause"), "autopilot/pause allowed in Read-Only Lock");
            Check(!BridgeController.IsMutatingEndpointPath("/api/sim/holiday/return"), "holiday/return allowed in Read-Only Lock");
            Check(!BridgeController.IsMutatingEndpointPath("/api/sim/logs/clear"), "logs/clear allowed in Read-Only Lock");
            Check(BridgeController.IsMutatingEndpointPath("/api/sim/autopilot/start"), "autopilot/start blocked in Read-Only Lock");
            Check(BridgeController.IsMutatingEndpointPath("/api/sim/continue"), "sim/continue blocked in Read-Only Lock");
            Check(BridgeController.IsMutatingEndpointPath("/api/sim/instant-result"), "sim/instant-result blocked in Read-Only Lock");

            // Save/Quit game lifecycle guards & option parsing
            Check(AutoSimHelper.CanSaveGameNow(false, false, false, true, out var rOk) && rOk == "", "CanSaveGameNow allows clean idle save");
            Check(AutoSimHelper.CanSaveGameNow(false, false, false, null, out _), "CanSaveGameNow allows when CanSave prop unavailable");
            Check(!AutoSimHelper.CanSaveGameNow(true, false, false, true, out var rSav) && rSav.Contains("đang lưu"), "CanSaveGameNow blocks while saving");
            Check(!AutoSimHelper.CanSaveGameNow(false, true, false, true, out var rProc) && rProc.Contains("xử lý"), "CanSaveGameNow blocks while processing");
            Check(!AutoSimHelper.CanSaveGameNow(false, false, true, true, out var rMatch) && rMatch.Contains("trận đấu"), "CanSaveGameNow blocks during match");
            Check(!AutoSimHelper.CanSaveGameNow(false, false, false, false, out var rCant) && rCant.Contains("chưa cho phép"), "CanSaveGameNow blocks when CanSave=false");

            AutoSimHelper.ParseQuitOptions(new Dictionary<string, string> { ["saveBeforeQuit"] = "true", ["mode"] = "exit" }, out bool sbq1, out bool tss1);
            Check(sbq1 && !tss1, "ParseQuitOptions parses saveBeforeQuit=true, mode=exit");
            AutoSimHelper.ParseQuitOptions(new Dictionary<string, string> { ["saveBeforeQuit"] = "false", ["mode"] = "start_screen" }, out bool sbq2, out bool tss2);
            Check(!sbq2 && tss2, "ParseQuitOptions parses mode=start_screen");
            AutoSimHelper.ParseQuitOptions(new Dictionary<string, string>(), out bool sbq3, out bool tss3);
            Check(!sbq3 && !tss3, "ParseQuitOptions defaults to exit without save");
            Check(Array.IndexOf(Plugin.BridgeCapabilities, "game_lifecycle") >= 0, "BridgeCapabilities includes game_lifecycle");
            Check(!BridgeController.IsMutatingEndpointPath("/api/sim/save-game"), "/api/sim/save-game stays available in Read-Only mode");
            Check(!BridgeController.IsMutatingEndpointPath("/api/sim/quit-game"), "/api/sim/quit-game stays available in Read-Only mode");

            // 7 Pro Feature Suites — Helper & Routing Safety Tests
            Check(BridgeController.IsNativeReadEndpointPath("/api/analytics/match-maps"), "match-maps is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/transfers/intel"), "transfers/intel is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/training/pro"), "training/pro is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/intel/radar"), "intel/radar is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/intel/work-permit"), "intel/work-permit is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/intel/fixture-conditions"), "intel/fixture-conditions is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/club/governance"), "club/governance is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/match/dugout"), "match/dugout is native read");
            Check(BridgeController.IsNativeReadEndpointPath("/api/inbox/messages"), "inbox/messages is native read");
            Check(BridgeController.IsMutatingEndpointPath("/api/transfers/intel/action"), "transfers/intel/action is mutating");
            Check(BridgeController.IsMutatingEndpointPath("/api/training/pro/action"), "training/pro/action is mutating");
            Check(BridgeController.IsMutatingEndpointPath("/api/intel/action"), "intel/action is mutating");
            Check(BridgeController.IsMutatingEndpointPath("/api/club/governance/action"), "club/governance/action is mutating");
            Check(BridgeController.IsMutatingEndpointPath("/api/setpieces/sync"), "setpieces/sync is mutating");
            Check(BridgeController.IsMutatingEndpointPath("/api/match/touchline-action"), "match/touchline-action is mutating");
            Check(BridgeController.IsMutatingEndpointPath("/api/inbox/respond"), "inbox/respond is mutating");
            Check(BridgeController.IsMutatingEndpointPath("/api/inbox/action"), "inbox/action is mutating");

            // TransferIntelHelper
            Check(TransferIntelHelper.NormalizeTransferIntelActionOp("persuade_agent_reengage", out var tiAct) && tiAct == ActionID.PersuadePlayerAgentToDisregardFailedContractNegotiations, "Maps persuade_agent_reengage");
            Check(TransferIntelHelper.NormalizeTransferIntelActionOp("trigger_auto_extend", out var tiExt) && tiExt == ActionID.PersonTriggerAutoExtendContractClause, "Maps trigger_auto_extend");
            Check(!TransferIntelHelper.NormalizeTransferIntelActionOp("invalid_op", out _), "Rejects invalid transfer intel op");
            Equal(5, TransferIntelHelper.ClausePersonProps.Length, "ClausePersonProps targets exact 5 ClubTransferClausesPersonReference props");
            Check(TransferIntelHelper.ClausePersonProps.Contains("TransferPersonClauses"), "ClausePersonProps includes TransferPersonClauses");

            // TrainingProHelper
            Equal("praise", TrainingProHelper.ClassifyTrainingPerformance(8.4), "Training >= 8.0 is praise");
            Equal("warn", TrainingProHelper.ClassifyTrainingPerformance(6.2), "Training < 6.5 is warn");
            Equal("warn", TrainingProHelper.ClassifyTrainingPerformance(6.5), "Training == 6.50 boundary classifies as warn");
            Equal("normal", TrainingProHelper.ClassifyTrainingPerformance(6.51), "Training 6.51 classifies as normal");
            Equal("normal", TrainingProHelper.ClassifyTrainingPerformance(0.0), "Unrated 0.0 is normal not warn");
            Equal("", TrainingProHelper.FormatMentoringEffect("0"), "MentoringEffect 0 maps to empty");
            Equal("Ít ảnh hưởng", TrainingProHelper.FormatMentoringEffect("1"), "MentoringEffect 1 maps to Ít ảnh hưởng");
            Equal("Ảnh hưởng vừa", TrainingProHelper.FormatMentoringEffect("2"), "MentoringEffect 2 maps to Ảnh hưởng vừa");
            Equal("Ảnh hưởng lớn", TrainingProHelper.FormatMentoringEffect("3"), "MentoringEffect 3 maps to Ảnh hưởng lớn");
            Equal("Ảnh hưởng rất lớn", TrainingProHelper.FormatMentoringEffect("4"), "MentoringEffect 4 maps to Ảnh hưởng rất lớn");
            Equal("", TrainingProHelper.FormatUnitType("0"), "Numeric unit.type 0 clears to empty");
            Equal("", TrainingProHelper.FormatUnitType("3"), "Numeric unit.type 3 clears to empty");
            var tipAttrs = TrainingProHelper.ParseTooltipAttributes("Tấn công - Chiến thuật Bình tĩnh, Chạy chỗ, Ngẫu hứng", 5);
            Equal(3, tipAttrs.Count, "Parses 3 attributes from Vietnamese tooltip");
            Equal("Bình tĩnh", tipAttrs[0], "Strips category prefix from first tooltip attribute");
            var weekGrid = TrainingProHelper.ParseCurrentWeekStringGrid(new[]
            {
                "Thứ Hai", "Chuyền bóng", "Triển khai", "",
                "Thứ Ba", "Dứt điểm", "", "",
                "Thứ Tư", "Phòng ngự", "", "",
                "Thứ Năm", "Tình huống cố định", "", "",
                "Thứ Sáu", "Chuẩn bị trận", "", "",
                "Thứ Bảy", "Thi đấu", "", "",
                "Chủ Nhật", "Nghỉ ngơi", "", ""
            });
            Equal(7, weekGrid.Count, "Parses 28-cell training grid into 7 days");
            Equal("Chuyền bóng · Triển khai", weekGrid[0].Label, "Joins non-empty sessions for Monday");
            Check(TrainingProHelper.NormalizeTrainingProAction("praise_training", out var tpKind, out var tpAct, out _) && tpKind == "player_action" && tpAct == ActionID.PraisePlayerTrainingDevelopment, "Maps praise_training");
            Check(TrainingProHelper.NormalizeTrainingProAction("copy_week", out var twKind, out _, out var twEv) && twKind == "event" && twEv == InteropEventIDs.EventFmxCopyTrainingWeek, "Maps copy_week");

            // SecretIntelHelper
            Check(SecretIntelHelper.GetSugarDaddyLabel(1).Contains("Foreground"), "SugarDaddy 1 label");
            var loanCrit = SecretIntelHelper.EvaluateLoanRecallAlert(1, 6.1, "Unhappy", "DC", "ST");
            Equal("critical", loanCrit.Severity, "Low apps + poor rating triggers critical recall alert");
            Check(SecretIntelHelper.FormatLoanHappiness("-44").Contains("Không hài lòng"), "Negative numeric loan happiness maps to Vietnamese unhappy label");
            Check(SecretIntelHelper.FormatLoanHappiness("79").Contains("Rất hài lòng"), "High numeric loan happiness maps to Vietnamese happy label");
            Equal("ST", SecretIntelHelper.DecodeLoanPositionBitmask("16384"), "Bit 14 decodes to ST");
            Equal("GK", SecretIntelHelper.DecodeLoanPositionBitmask("1"), "Bit 0 decodes to GK");
            Equal("", SecretIntelHelper.DecodeLoanPositionBitmask("0"), "Mask 0 decodes to empty");
            Equal("Ra sân thường xuyên • Đá đúng vị trí", SecretIntelHelper.JoinCleanLoanComments(new[] { "Ra sân thường xuyên", "System.Collections.Generic.List`1[SI.Core.TypedValue]", "Đá đúng vị trí" }), "Filters raw C# type leaks from loan comments");
            Equal("Khô ráo", SecretIntelHelper.FormatWeatherEnum("0", true), "Precipitation 0 maps to Khô ráo");
            Equal("Mưa phùn", SecretIntelHelper.FormatWeatherEnum("1", true), "Precipitation 1 maps to Mưa phùn");
            Equal("Mưa vừa", SecretIntelHelper.FormatWeatherEnum("2", true), "Precipitation 2 maps to Mưa vừa");
            Equal("Mưa to", SecretIntelHelper.FormatWeatherEnum("3", true), "Precipitation 3 maps to Mưa to");
            Equal("", SecretIntelHelper.FormatWeatherEnum("2", false), "Non-precipitation bare digit 2 maps to empty");
            Equal("", SecretIntelHelper.FormatWeatherEnum("0", false), "Non-precipitation bare digit 0 maps to empty");
            Equal("Nắng nhẹ", SecretIntelHelper.FormatWeatherEnum("Nắng nhẹ", false), "Descriptive weather string preserved");
            Equal("", SecretIntelHelper.SanitizeWorkPermitText("0"), "WorkPermit text '0' sanitized to empty");
            Equal("", SecretIntelHelper.SanitizeWorkPermitText("-"), "WorkPermit text '-' sanitized to empty");
            var wpNegPts = SecretIntelHelper.ClassifyWorkPermitVerdict(true, "", "", -1);
            Check(!wpNegPts.Summary.Contains("-1"), "Negative GBE points (-1) never leaks into WorkPermit verdict summary");

            // MatchAnalyticsProHelper & Raw Type Leak Guard
            Equal("Sân nhà", MatchAnalyticsProHelper.SanitizeVenue("1"), "Venue digit 1 maps to Sân nhà");
            Equal("Sân khách", MatchAnalyticsProHelper.SanitizeVenue("0"), "Venue digit 0 maps to Sân khách");
            Equal("Sân khách", MatchAnalyticsProHelper.SanitizeVenue("2"), "Venue digit 2 maps to Sân khách");
            Check(DynamicValueHelper.IsRawTypeNameDump("System.Collections.Generic.List`1[SI.Core.TypedValue]"), "Detects IL2CPP List<TypedValue> type dump");
            Equal("", DynamicValueHelper.SanitizeText("System.Collections.Generic.List`1[SI.Core.TypedValue]"), "SanitizeText clears IL2CPP List<TypedValue> leak");

            // ClubGovernanceHelper
            Equal("critical", ClubGovernanceHelper.ClassifyPromiseRisk(5, 92.0, "Unhappy", true), "Imminent unhappy promise is critical");
            Equal("completed", ClubGovernanceHelper.ClassifyPromiseRisk(-18, 100.0, "", false, "Đã hoàn thành"), "Completed promise with durationText classifies as completed");
            Equal("completed", ClubGovernanceHelper.ClassifyPromiseRisk(-18, 100.0, "", false), "Non-ongoing past-due promise without broken status classifies as completed");
            Equal("critical", ClubGovernanceHelper.ClassifyPromiseRisk(-5, 100.0, "Broken", false, "Đã hoàn thành"), "Broken promise stays critical even if expired");
            Equal("", ClubGovernanceHelper.FormatBoardRequestStatus("5", "Đã chấp thuận"), "Bare numeric BoardRequest status cleared when outcome present");
            Equal("Chưa áp dụng", ClubGovernanceHelper.FormatCodeOfConductStatus("0", 0), "CodeOfConduct status 0 maps to Chưa áp dụng");
            Equal("Đang áp dụng", ClubGovernanceHelper.FormatCodeOfConductStatus("1", 1), "CodeOfConduct status 1 maps to Đang áp dụng");
            Equal("Cần xem xét", ClubGovernanceHelper.FormatCodeOfConductStatus("2", 2), "CodeOfConduct status 2 maps to Cần xem xét");
            Check(ClubGovernanceHelper.NormalizeGovernanceAction("make_board_request", out var govAct) && govAct == ActionID.MakeBoardRequest, "Maps make_board_request");
            Check(ClubGovernanceHelper.NormalizeSetPieceSyncOp("captain_quick_pick", out var spEv) && spEv == InteropEventIDs.EventFmxCaptainQuickPick, "Maps captain_quick_pick");

            // TouchlineConsoleHelper
            Check(TouchlineConsoleHelper.NormalizeTouchlineAction("shout", out var tlEv, out bool tlNeedsVal) && tlEv == InteropEventIDs.EventFmxChangeTeamTouchlineTalk && tlNeedsVal, "Maps touchline shout");
            Equal(8, TouchlineConsoleHelper.GetStandardTouchlineShouts().Length, "8 standard touchline shouts");

            // PortalInboxHelper
            Equal("must_respond", PortalInboxHelper.CategorizeInboxMessage("Cần phản hồi", "Chọn phương án", "", true, true), "Priority respondable message is must_respond");
            Equal("injury", PortalInboxHelper.CategorizeInboxMessage("Amad chấn thương bắp chân", "Nghỉ 3 tuần", "", false, false), "Vietnamese injury categorized as injury");
            Equal("unread", PortalInboxHelper.NormalizeInboxScope("UNREAD"), "Normalizes inbox scope");
            Equal("", PortalInboxHelper.SanitizeTagToken("27"), "Purely numeric inbox tag token cleared");
            Equal("", PortalInboxHelper.SanitizeTagsString("9, 27"), "Purely numeric inbox tags list cleared");
            Equal("Chuyển nhượng", PortalInboxHelper.SanitizeTagsString("9, Chuyển nhượng, 27"), "Preserves textual tags while stripping numeric tokens");
            Equal("Đoạn 1 đã hoàn tất.\n\nĐoạn 2 chi tiết.", PortalInboxHelper.MergeInboxBubbleAndBody("Đoạn 1   đã hoàn tất.", "Đoạn 1 đã hoàn tất.\n\nĐoạn 2 chi tiết."), "Whitespace-normalized merge prevents duplicating paragraph 1");
            Equal("Đoạn mở đầu.\n\nNội dung chi tiết khác.", PortalInboxHelper.MergeInboxBubbleAndBody("Đoạn mở đầu.", "Nội dung chi tiết khác."), "Distinct bubble and body merge cleanly");

            // MiniJson.CleanRichText — preserve prose between SI.Text embedded links while stripping genuine control metadata
            Equal("Trận đấu giữa Man Utd gặp Shakhtar", MiniJson.CleanRichText("Trận đấu giữa \u0002Man Utd\u0001 gặp \u0002Shakhtar\u0001"), "CleanRichText preserves Vietnamese prose between \\u0002...\\u0001 links");
            string b64ManUtd = "AwAAACAxMTEBIgMgMDExHAAAAGRpdUeTQSMAZmVyZBsCABhZY09PAQMBdG5paAEaIgAAAE5o4bqlbiDEkeG7gyB4ZW0gTWFuY2hlc3RlciBVbml0ZWQ=";
            string b64Shakhtar = "AwAAACAxMTEBIgMgMDExHAAAAGRpdUeTQSMAZmVyZNEFABhZY09PAQMBdG5paAEaIQAAAE5o4bqlbiDEkeG7gyB4ZW0gU2hha2h0YXIgRG9uZXRzaw==";
            Equal("Trận đấu giữa Man Utd và Shakhtar được phát sóng trực tiếp", MiniJson.CleanRichText("Trận đấu giữa \u0001" + b64ManUtd + "\u0002Man Utd\u0001 và \u0001" + b64Shakhtar + "\u0002Shakhtar\u0001 được phát sóng trực tiếp"), "CleanRichText strips 116-char FM27 Base64 SI record metadata while preserving prose between links");
            Equal("Man Utd và Shakhtar", MiniJson.CleanRichText("\u0001<link#1>\u0002Man Utd\u0001 và \u0001<link#2>\u0002Shakhtar\u0001"), "CleanRichText preserves Vietnamese prose between \\u0001<tag>\\u0002...\\u0001 links");
            Equal("Match between Man Utd vs Shakhtar", MiniJson.CleanRichText("Match between \u0002Man Utd\u0001 vs \u0002Shakhtar\u0001"), "CleanRichText preserves English prose with spaces between links");
            Equal("Lammens (Bỉ) - Club Brugge", MiniJson.CleanRichText("\u0002Lammens\u0001 (\u0002Bỉ\u0001) - \u0002Club Brugge\u0001"), "CleanRichText preserves punctuation/parens between links");
            Equal("10% of Man Utd", MiniJson.CleanRichText("\u000210\u0001% of \u0002Man Utd\u0001"), "CleanRichText preserves percent prose starting with %");
            Equal("Cảnh báo chấn thương", MiniJson.CleanRichText("\u0001color:red\u0002Cảnh báo chấn thương"), "CleanRichText still strips genuine \\u0001color:red\\u0002 control tags");
            Equal("Man Utd", MiniJson.CleanRichText("\u0001<link#1>\u0002Man Utd\u0001"), "CleanRichText still strips genuine \\u0001<link#1>\\u0002 tags");
            Equal("Hello", MiniJson.CleanRichText("\u0001\u0002Hello"), "CleanRichText strips empty \\u0001\\u0002 control pair");

            // TransferIntelHelper — sentinel date, agent response time, agent scope
            Check(TransferIntelHelper.IsSentinelDate("1900-01-01"), "IsSentinelDate detects 1900-01-01");
            Check(TransferIntelHelper.IsSentinelDate("1900-01-02"), "IsSentinelDate detects 1900-01-02");
            Check(TransferIntelHelper.IsSentinelDate("0001-01-01"), "IsSentinelDate detects 0001-01-01");
            Check(TransferIntelHelper.IsSentinelDate("1901-12-31"), "IsSentinelDate detects year <= 1901");
            Check(TransferIntelHelper.IsSentinelDate(""), "IsSentinelDate treats empty string as sentinel");
            Check(!TransferIntelHelper.IsSentinelDate("2027-07-06"), "IsSentinelDate allows valid modern ISO date");
            Equal("", TransferIntelHelper.SanitizeAgentResponseTime("46344 ngày trước"), "SanitizeAgentResponseTime strips unset 1900-epoch days (VN)");
            Equal("", TransferIntelHelper.SanitizeAgentResponseTime("46,343 days ago"), "SanitizeAgentResponseTime strips comma-formatted 1900-epoch days");
            Equal("", TransferIntelHelper.SanitizeAgentResponseTime("1900-01-01"), "SanitizeAgentResponseTime strips 1900-01-01");
            Equal("", TransferIntelHelper.SanitizeAgentResponseTime("0"), "SanitizeAgentResponseTime strips bare 0");
            Equal("", TransferIntelHelper.SanitizeAgentResponseTime("-"), "SanitizeAgentResponseTime strips bare dash");
            Equal("2 ngày", TransferIntelHelper.SanitizeAgentResponseTime("2 ngày"), "SanitizeAgentResponseTime preserves normal response time");
            Equal("Nội địa", TransferIntelHelper.FormatAgentScope("0"), "FormatAgentScope 0 -> Nội địa");
            Equal("Khu vực", TransferIntelHelper.FormatAgentScope("1"), "FormatAgentScope 1 -> Khu vực");
            Equal("Quốc tế", TransferIntelHelper.FormatAgentScope("2"), "FormatAgentScope 2 -> Quốc tế");
            Equal("Toàn cầu", TransferIntelHelper.FormatAgentScope("3"), "FormatAgentScope 3 -> Toàn cầu");
            Equal("", TransferIntelHelper.FormatAgentScope("99"), "FormatAgentScope unknown bare digit -> empty");
            Equal("Châu Âu", TransferIntelHelper.FormatAgentScope("Châu Âu"), "FormatAgentScope preserves descriptive text");

            // SecretIntelHelper — position-aware squad attribute gaps
            var gkAttrs = new Dictionary<string, int>
            {
                ["pace"] = 6, ["acceleration"] = 6, ["stamina"] = 8, ["passing"] = 9,
                ["tackling"] = 3, ["finishing"] = 2, ["decisions"] = 14, ["composure"] = 14,
                ["workRate"] = 10, ["positioning"] = 14
            };
            var gkPos = new Dictionary<string, int> { ["GK"] = 20, ["DC"] = 1, ["ST"] = 1 };
            Check(SecretIntelHelper.BuildPositionAwareSquadGapAttrMap(gkAttrs, gkPos, true) == null, "Pure GK excluded from outfield squad gaps");

            var cbAttrs = new Dictionary<string, int>
            {
                ["pace"] = 15, ["acceleration"] = 14, ["stamina"] = 15, ["passing"] = 14,
                ["tackling"] = 17, ["finishing"] = 4, ["decisions"] = 15, ["composure"] = 15,
                ["workRate"] = 15, ["positioning"] = 17
            };
            var cbPos = new Dictionary<string, int> { ["DC"] = 20, ["DM"] = 10, ["MC"] = 8, ["ST"] = 3 };
            var cbMap = SecretIntelHelper.BuildPositionAwareSquadGapAttrMap(cbAttrs, cbPos, false);
            Check(cbMap != null && !cbMap.ContainsKey("finishing") && cbMap.ContainsKey("tackling") && cbMap.ContainsKey("positioning"), "CB excludes finishing and keeps tackling/positioning");

            var stAttrs = new Dictionary<string, int>
            {
                ["pace"] = 17, ["acceleration"] = 17, ["stamina"] = 15, ["passing"] = 14,
                ["tackling"] = 5, ["finishing"] = 17, ["decisions"] = 15, ["composure"] = 16,
                ["workRate"] = 15, ["positioning"] = 6
            };
            var stPos = new Dictionary<string, int> { ["ST"] = 20, ["AML"] = 15, ["DC"] = 1, ["MC"] = 5 };
            var stMap = SecretIntelHelper.BuildPositionAwareSquadGapAttrMap(stAttrs, stPos, false);
            Check(stMap != null && stMap.ContainsKey("finishing") && !stMap.ContainsKey("tackling") && !stMap.ContainsKey("positioning"), "ST keeps finishing and excludes tackling/positioning");

            var cmAttrs = new Dictionary<string, int>
            {
                ["pace"] = 15, ["acceleration"] = 15, ["stamina"] = 17, ["passing"] = 16,
                ["tackling"] = 15, ["finishing"] = 14, ["decisions"] = 16, ["composure"] = 16,
                ["workRate"] = 17, ["positioning"] = 15
            };
            var cmPos = new Dictionary<string, int> { ["MC"] = 20, ["DM"] = 16, ["AMC"] = 14, ["DC"] = 8 };
            var cmMap = SecretIntelHelper.BuildPositionAwareSquadGapAttrMap(cmAttrs, cmPos, false);
            Check(cmMap != null && cmMap.ContainsKey("finishing") && cmMap.ContainsKey("tackling") && cmMap.ContainsKey("positioning"), "Box-to-box CM included in finishing, tackling, and positioning");

            var posGaps = SecretIntelHelper.ComputeSquadAttributeGaps(new List<Dictionary<string, int>> { cbMap, stMap, cmMap }, 14.5);
            var finGap = posGaps.FirstOrDefault(r => r.Key == "finishing");
            var tklGap = posGaps.FirstOrDefault(r => r.Key == "tackling");
            var pacGap = posGaps.FirstOrDefault(r => r.Key == "pace");
            Check(finGap != null && finGap.SampleSize == 2 && finGap.SquadAverage == 15.5, "Finishing gap averages only attackers/mids (sampleSize=2, avg=15.5)");
            Check(tklGap != null && tklGap.SampleSize == 2 && tklGap.SquadAverage == 16.0, "Tackling gap averages only defenders/mids (sampleSize=2, avg=16.0)");
            Check(pacGap != null && pacGap.SampleSize == 3, "Pace gap averages all 3 outfield players (sampleSize=3)");

            // AutoSimHelper — continue blocked detection
            Check(!AutoSimHelper.IsContinueBlockedByActionableTask("CanContinue", "can_continue", false, false), "CanContinue is not blocked");
            Check(!AutoSimHelper.IsContinueBlockedByActionableTask("Fixtures", "forced_screen", false, false), "Forced screen Fixtures is not blocked");
            Check(AutoSimHelper.IsContinueBlockedByActionableTask("NeedAction", "injury_treatment", true, false), "NeedAction / injury_treatment is blocked");
            Check(AutoSimHelper.IsContinueBlockedByActionableTask("SubmitTeam", "submit_team", false, true), "SubmitTeam is blocked");
            Check(AutoSimHelper.IsContinueBlockedByActionableTask("Tactics", "can_continue", false, false), "Tactics state is blocked");
            Check(AutoSimHelper.IsContinueBlockedByActionableTask("Registration", "can_continue", false, false), "Registration state is blocked");
            Check(AutoSimHelper.IsContinueBlockedByActionableTask("SquadNumbers", "squad_numbers", false, false), "SquadNumbers state is blocked");

            // [v7.3.1] DynamicsHelper — signed atmosphere conversion & Feedback DynamicReference extraction
            Equal(0, DynamicsHelper.ConvertSignedAtmosphereToPct(-100), "ConvertSignedAtmosphereToPct(-100) == 0");
            Equal(50, DynamicsHelper.ConvertSignedAtmosphereToPct(0), "ConvertSignedAtmosphereToPct(0) == 50");
            Equal(62, DynamicsHelper.ConvertSignedAtmosphereToPct(24), "ConvertSignedAtmosphereToPct(24) == 62");
            Equal(100, DynamicsHelper.ConvertSignedAtmosphereToPct(100), "ConvertSignedAtmosphereToPct(100) == 100");
            Equal(0, DynamicsHelper.ConvertSignedAtmosphereToPct(-250), "ConvertSignedAtmosphereToPct clamps below -100 to 0");
            Equal(100, DynamicsHelper.ConvertSignedAtmosphereToPct(250), "ConvertSignedAtmosphereToPct clamps above 100 to 100");

            DynamicsHelper.ExtractFeedbackValues(62, 24, "Tốt", "Bầu không khí phòng thay đồ rất tích cực", true, out int fbPct1, out string fbLbl1, out string fbDesc1);
            Equal(62, fbPct1, "ExtractFeedbackValues prefers pct100 over rawSigned");
            Equal("Tốt", fbLbl1, "ExtractFeedbackValues returns cleaned short label");
            Equal("Bầu không khí phòng thay đồ rất tích cực", fbDesc1, "ExtractFeedbackValues returns cleaned long description");

            DynamicsHelper.ExtractFeedbackValues(140, 24, "Xuất sắc", "", true, out int fbPctClampHi, out _, out _);
            Equal(100, fbPctClampHi, "ExtractFeedbackValues clamps pct100 > 100 to 100");
            DynamicsHelper.ExtractFeedbackValues(-12, 24, "Kém", "", true, out int fbPctClampLo, out _, out _);
            Equal(0, fbPctClampLo, "ExtractFeedbackValues clamps pct100 < 0 to 0");

            DynamicsHelper.ExtractFeedbackValues(null, 24, "Tốt", "Desc", true, out int fbPctSigned, out string fbLblSigned, out _);
            Equal(62, fbPctSigned, "ExtractFeedbackValues converts rawSigned when signedScale=true and pct100 is null");
            Equal("Tốt", fbLblSigned, "ExtractFeedbackValues keeps label on rawSigned fallback");

            DynamicsHelper.ExtractFeedbackValues(null, 15, "", "", false, out int fbPctUnsigned, out _, out _);
            Equal(75, fbPctUnsigned, "ExtractFeedbackValues delegates rawSigned to NormalizeMetricPct when signedScale=false");

            DynamicsHelper.ExtractFeedbackValues(null, null, "Very Good", "SI.Bindable.DynamicReference", true, out int fbPctText, out string fbLblText, out string fbDescLeak);
            Equal(85, fbPctText, "ExtractFeedbackValues falls back to shortText tier parsing when numerics null");
            Equal("Very Good", fbLblText, "ExtractFeedbackValues preserves shortText");
            Equal("", fbDescLeak, "ExtractFeedbackValues strips raw type name dumps from description");

            DynamicsHelper.ExtractFeedbackValues(null, null, "", "", true, out int fbPctEmpty, out _, out _);
            Equal(-1, fbPctEmpty, "ExtractFeedbackValues returns -1 when all inputs empty");

            Check(DynamicsHelper.TeamDynamicsProps.Contains("ClubAtmosphereFeedback"), "TeamDynamicsProps includes ClubAtmosphereFeedback");
            Check(DynamicsHelper.TeamDynamicsProps.Contains("MatchCohesionFeedback"), "TeamDynamicsProps includes MatchCohesionFeedback");
            Check(DynamicsHelper.TeamDynamicsProps.Contains("ManagerialSupportFeedback"), "TeamDynamicsProps includes ManagerialSupportFeedback");
            Check(DynamicsHelper.TeamDynamicsProps.Contains("ManagerSupportPlayersSupportiveCount"), "TeamDynamicsProps includes ManagerSupportPlayersSupportiveCount");
            Check(DynamicsHelper.TeamDynamicsProps.Contains("ManagerSupportPlayersNeutralCount"), "TeamDynamicsProps includes ManagerSupportPlayersNeutralCount");
            Check(DynamicsHelper.TeamDynamicsProps.Contains("ManagerSupportPlayersOpposingCount"), "TeamDynamicsProps includes ManagerSupportPlayersOpposingCount");
            Check(DynamicsHelper.TeamDynamicsProps.Contains("JobSecurityStatus"), "TeamDynamicsProps includes JobSecurityStatus");
            Check(DynamicsHelper.ManagerPromiseProps.Contains("HumanActivePromisesMadeList"), "ManagerPromiseProps includes HumanActivePromisesMadeList");
            Check(DynamicsHelper.ManagerPromiseProps.Contains("HumanPlayerPromises"), "ManagerPromiseProps includes HumanPlayerPromises");
            Check(DynamicsHelper.ManagerPromiseProps.Contains("HumanBoardPromises"), "ManagerPromiseProps includes HumanBoardPromises");

            // [v7.3.1] ClubGovernanceHelper & CanonicalActionHelper — direct captain/vice-captain & transfer status actions
            Check(ClubGovernanceHelper.NormalizeGovernanceAction("make_captain", out var makeCapAct) && makeCapAct == ActionID.PlayerMakeCaptain, "Maps make_captain to ActionID.PlayerMakeCaptain");
            Check(ClubGovernanceHelper.NormalizeGovernanceAction("make_vice_captain", out var makeVcAct) && makeVcAct == ActionID.PlayerMakeViceCaptain, "Maps make_vice_captain to ActionID.PlayerMakeViceCaptain");
            Check(ClubGovernanceHelper.NormalizeGovernanceAction("loan_list_player", out var loanAct) && loanAct == ActionID.PersonSetPlayersTransferStatus, "Maps loan_list_player to ActionID.PersonSetPlayersTransferStatus");
            Check(ClubGovernanceHelper.NormalizeGovernanceAction("remove_loan_list", out var rmLoanAct) && rmLoanAct == ActionID.PersonRemovePlayersFromLoanList, "Maps remove_loan_list to ActionID.PersonRemovePlayersFromLoanList");
            Check(ClubGovernanceHelper.NormalizeGovernanceAction("remove_transfer_list", out var rmTrAct) && rmTrAct == ActionID.PersonRemovePlayersFromTransferList, "Maps remove_transfer_list to ActionID.PersonRemovePlayersFromTransferList");
            Check(ClubGovernanceHelper.IsPlayerTargetedGovernanceAction(ActionID.PlayerMakeCaptain), "PlayerMakeCaptain is player-targeted");
            Check(ClubGovernanceHelper.IsPlayerTargetedGovernanceAction(ActionID.PlayerMakeViceCaptain), "PlayerMakeViceCaptain is player-targeted");
            Check(ClubGovernanceHelper.IsPlayerTargetedGovernanceAction(ActionID.PersonSetPlayersTransferStatus), "PersonSetPlayersTransferStatus is player-targeted");
            Check(!ClubGovernanceHelper.IsPlayerTargetedGovernanceAction(ActionID.MakeBoardRequest), "MakeBoardRequest is NOT player-targeted");
            Check(ClubGovernanceHelper.TeamLeadershipProps.Contains("JobSecurityStatus"), "TeamLeadershipProps includes JobSecurityStatus");

            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PlayerMakeCaptain, null), "ShouldUseCanonicalExecution(PlayerMakeCaptain, null) == true");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PlayerMakeViceCaptain, null), "ShouldUseCanonicalExecution(PlayerMakeViceCaptain, null) == true");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PersonSetPlayersTransferStatus, null), "ShouldUseCanonicalExecution(PersonSetPlayersTransferStatus, null) == true");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PersonRemovePlayersFromLoanList, null), "ShouldUseCanonicalExecution(PersonRemovePlayersFromLoanList, null) == true");
            Equal(true, CanonicalActionHelper.ShouldUseCanonicalExecution(ActionID.PersonRemovePlayersFromTransferList, null), "ShouldUseCanonicalExecution(PersonRemovePlayersFromTransferList, null) == true");

            // [v7.3.1] PortalInboxHelper — effective deadline filtering & inbox limits
            Equal("", PortalInboxHelper.FilterEffectiveDeadlineText("Ngay bây giờ", false, false, false), "Non-priority no-button message suppresses fake 'Ngay bây giờ' deadline");
            Equal("", PortalInboxHelper.FilterEffectiveDeadlineText("Ngay bây giờ", true, true, true), "Already-responded priority message suppresses deadline");
            Equal("Ngay bây giờ", PortalInboxHelper.FilterEffectiveDeadlineText("Ngay bây giờ", true, false, false), "Active priority message preserves deadline");
            Equal("20/11/2026", PortalInboxHelper.FilterEffectiveDeadlineText("20/11/2026", false, true, false), "Unresponded message with response buttons preserves deadline");
            Equal("general", PortalInboxHelper.CategorizeInboxMessage("Đội U21 sẵn sàng cho trận đấu", "Danh sách cầu thủ có thể thi đấu", "", false, false), "Non-priority informational U21 message without buttons is general, not must_respond");
            Equal(5, PortalInboxHelper.ClampInboxLimit(1), "ClampInboxLimit clamps below MinInboxLimit to 5");
            Equal(25, PortalInboxHelper.ClampInboxLimit(25), "ClampInboxLimit preserves DefaultInboxLimit=25");
            Equal(50, PortalInboxHelper.ClampInboxLimit(50), "ClampInboxLimit supports up to MaxInboxLimit=50");
            Equal(50, PortalInboxHelper.ClampInboxLimit(99), "ClampInboxLimit clamps above MaxInboxLimit to 50");

            // [v7.3.2] TrainingProHelper — automated native ConversationEditSession option selector (Bulk Praise / Warn)
            var praiseTurn0 = new List<TrainingProHelper.TrainingTalkOption>
            {
                new TrainingProHelper.TrainingTalkOption { GroupTitle = "Cấp độ Huấn luyện", Text = "Tôi thật sự hài lòng với những nỗ lực...", EventId = 34, ResponseValue = 1751 },
                new TrainingProHelper.TrainingTalkOption { GroupTitle = "Cấp độ Huấn luyện", Text = "Bạn đã tập luyện rất tốt trong thời gian gần đây, hãy tiếp tục nhé!", EventId = 34, ResponseValue = 1750 }
            };
            Equal(1, TrainingProHelper.SelectTrainingTalkOption(praiseTurn0, 0, true), "Praise Turn 0 prefers primary training praise option 1750");

            var warnTurn0 = new List<TrainingProHelper.TrainingTalkOption>
            {
                new TrainingProHelper.TrainingTalkOption { GroupTitle = "Cấp độ Huấn luyện", Text = "Tôi khá thất vọng vì bạn đã không phát triển tốt...", EventId = 34, ResponseValue = 1251 },
                new TrainingProHelper.TrainingTalkOption { GroupTitle = "Cấp độ Huấn luyện", Text = "Tôi rất thất vọng với phong độ tập luyện gần đây của bạn.", EventId = 34, ResponseValue = 1250 }
            };
            Equal(1, TrainingProHelper.SelectTrainingTalkOption(warnTurn0, 0, false), "Warn Turn 0 prefers primary training warn option 1250");

            var warnTurn1Trap = new List<TrainingProHelper.TrainingTalkOption>
            {
                new TrainingProHelper.TrainingTalkOption { GroupTitle = "Đề xuất mục tiêu", Text = "Tôi nghĩ đặt một mục tiêu cho bạn là ý tưởng tốt...", EventId = 34, ResponseValue = 1686 },
                new TrainingProHelper.TrainingTalkOption { GroupTitle = "Đồng ý", Text = "Tôi rất vui vì cậu hiểu, hãy tiếp tục làm việc chăm chỉ để cải thiện.", EventId = 34, ResponseValue = 1699 }
            };
            Check(TrainingProHelper.IsTargetOrPromiseTalkOption(warnTurn1Trap[0]), "Option 1686 / Đề xuất mục tiêu is flagged as Target/Promise trap");
            Check(!TrainingProHelper.IsTargetOrPromiseTalkOption(warnTurn1Trap[1]), "Option 1699 / Đồng ý is NOT flagged as Target/Promise trap");
            Equal(1, TrainingProHelper.SelectTrainingTalkOption(warnTurn1Trap, 1, false), "Warn Turn 1 strictly skips Đề xuất mục tiêu (1686) and picks Đồng ý (1699)");

            var exitTurn = new List<TrainingProHelper.TrainingTalkOption>
            {
                new TrainingProHelper.TrainingTalkOption { GroupTitle = "Đồng ý", Text = "Tiếp tục nói thêm", EventId = 34, ResponseValue = 1699 },
                new TrainingProHelper.TrainingTalkOption { Text = "Kết thúc trò chuyện", EventId = 31, ResponseValue = -1, IsExit = true }
            };
            Check(TrainingProHelper.IsExitTalkOption(exitTurn[1]), "Event 31 / Kết thúc trò chuyện is detected as exit option");
            Equal(1, TrainingProHelper.SelectTrainingTalkOption(exitTurn, 1, true), "Turn >= 1 immediately prefers Exit / End Conversation over follow-up replies");

            // [v7.3.3] ActiveBanHelper — genuinely active bans via BansOverview / BanOverviewDefault (not historical SuspensionsCount)
            Check(ClubAuditHelper.AuditPlayerProps.Contains("BansOverview"), "AuditPlayerProps binds BansOverview");
            Check(ClubAuditHelper.AuditPlayerProps.Contains("BanOverviewDefault"), "AuditPlayerProps binds BanOverviewDefault");
            Check(!ClubAuditHelper.AuditPlayerProps.Contains("SuspensionsCount"), "AuditPlayerProps does NOT rely on historical SuspensionsCount");
            Equal(0L, ActiveBanHelper.ComputeActiveBanMatches(new[]
            {
                new ActiveBanHelper.ActiveBanEntry { IsActive = false, Duration = 2, DurationText = "2 trận", ScopeKey = "English" },
                new ActiveBanHelper.ActiveBanEntry { IsActive = false, Duration = 1, DurationText = "1 trận", ScopeKey = "European" }
            }), "Inactive yellow-card progress entries yield 0 active bans");
            Equal(1L, ActiveBanHelper.ComputeActiveBanMatches(new[]
            {
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 1, DurationText = "1 trận", ScopeKey = "English" },
                new ActiveBanHelper.ActiveBanEntry { IsActive = false, Duration = 1, DurationText = "1 trận", ScopeKey = "European" }
            }), "Single active 1-match domestic ban yields 1");
            Equal(1L, ActiveBanHelper.ComputeActiveBanMatches(new[]
            {
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 2, DurationText = "2 trận (còn 1)", ScopeKey = "English" }
            }), "Partially served Vietnamese ban '2 trận (còn 1)' extracts 1 remaining match");
            Equal(2L, ActiveBanHelper.ComputeActiveBanMatches(new[]
            {
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 3, DurationText = "3 matches (2 remaining)", ScopeKey = "English" }
            }), "Partially served English ban '3 matches (2 remaining)' extracts 2 remaining matches");
            Equal(3L, ActiveBanHelper.ComputeActiveBanMatches(new[]
            {
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 3, DurationText = "3 trận", ScopeKey = "English" },
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 3, DurationText = "3 trận", ScopeKey = "English" }
            }), "Duplicate scope entries deduplicate instead of double-counting");
            Equal(4L, ActiveBanHelper.ComputeActiveBanMatches(new[]
            {
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 3, DurationText = "3 trận", ScopeKey = "English" },
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 1, DurationText = "1 trận", ScopeKey = "European" }
            }), "Distinct active competition scopes sum cleanly");
            Equal(1L, ActiveBanHelper.ComputeActiveBanMatches(new[]
            {
                new ActiveBanHelper.ActiveBanEntry { IsActive = true, Duration = 0, DurationText = "", ScopeKey = "English" }
            }), "Active ban with 0 duration still reports at least 1 match");

            // [v7.3.3] AutoSimHelper — Priority News button selectors for Press Conference, Transfer Offers, Contracts, Advice & Captain
            Equal(1, AutoSimHelper.SelectPressConferenceButtonIndex(new[] { "Tham dự họp báo", "Cử trợ lý" }, "assistant"), "Press assistant picks 'Cử trợ lý' and never 'Tham dự'");
            Equal(1, AutoSimHelper.SelectPressConferenceButtonIndex(new[] { "Attend Press Conference", "Send Assistant" }, "assistant"), "English press assistant picks 'Send Assistant'");
            Equal(2, AutoSimHelper.SelectPressConferenceButtonIndex(new[] { "Tham dự", "Cử trợ lý", "Từ chối phỏng vấn" }, "no_comment"), "Press no_comment prefers decline/refuse over assistant on invitation");
            Equal(1, AutoSimHelper.SelectPressConferenceButtonIndex(new[] { "Tham dự họp báo", "Cử trợ lý" }, "early_exit"), "Press early_exit falls back to 'Cử trợ lý' when invitation has no decline button");
            Equal(-1, AutoSimHelper.SelectPressConferenceButtonIndex(new[] { "Tham dự họp báo", "Cử trợ lý" }, "pause"), "Press pause returns -1");
            Equal(-1, AutoSimHelper.SelectPressConferenceButtonIndex(new[] { "Tham dự họp báo" }, "assistant"), "Press assistant never clicks 'Tham dự họp báo'");

            Equal(1, AutoSimHelper.SelectTransferOfferButtonIndex(new[] { "Chấp nhận tất cả đề nghị còn lại", "Từ chối tất cả đề nghị còn lại" }, "reject_all"), "Transfer reject_all picks 'Từ chối tất cả đề nghị còn lại'");
            Equal(1, AutoSimHelper.SelectTransferOfferButtonIndex(new[] { "Accept Offer", "Delay for 1 Week", "Reject Offer" }, "delay_week"), "Transfer delay_week picks 'Delay for 1 Week'");
            Equal(-1, AutoSimHelper.SelectTransferOfferButtonIndex(new[] { "Chấp nhận tất cả đề nghị còn lại" }, "reject_all"), "Transfer reject_all strictly never picks accept");
            Equal("transfer_offer", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Các lời đề nghị cho mượn đã được đưa ra cho McLaughlin", true, false, false, false, false, false, 0), "Vietnamese loan offer title classifies as transfer_offer");
            Equal("press_conference", AutoSimHelper.ClassifyFlowState("NeedAction", "Cần phản hồi", "Họp báo trước trận đấu sắp bắt đầu", true, false, false, false, false, false, 0), "Vietnamese pre-match press invitation classifies as press_conference");

            Equal(0, AutoSimHelper.SelectContractExpiringButtonIndex(new[] { "Giao Giám đốc thể thao gia hạn", "Bỏ qua" }, "dof_negotiate"), "Contract dof_negotiate picks DoF button");
            Equal(1, AutoSimHelper.SelectContractExpiringButtonIndex(new[] { "Giao Giám đốc thể thao gia hạn", "Bỏ qua" }, "ignore"), "Contract ignore picks ignore button");
            Equal(0, AutoSimHelper.SelectAdviceButtonIndex(new[] { "Áp dụng tất cả", "Xác nhận" }, "apply_all"), "Advice apply_all picks 'Áp dụng tất cả'");
            Equal(1, AutoSimHelper.SelectAdviceButtonIndex(new[] { "Áp dụng tất cả", "Xác nhận" }, "acknowledge"), "Advice acknowledge picks 'Xác nhận'");
            Equal(0, AutoSimHelper.SelectCaptainButtonIndex(new[] { "Chọn nhanh", "Xác nhận" }, "quick_pick"), "Captain quick_pick picks 'Chọn nhanh'");

            // [v7.3.3] AutoSimHelper.ComputeEffectiveHasImmediateTask — ignore completed/invalidated ImmediateUserRequiredTask cards
            Check(!AutoSimHelper.ComputeEffectiveHasImmediateTask(true, false, "CanContinue", 0, false, false, 0), "HasTask=true + IsValid=false (completed Rashford injury card) is NOT an active task");
            Check(!AutoSimHelper.ComputeEffectiveHasImmediateTask(true, false, "NeedAction", 1, true, false, 2), "IsValid=false explicitly clears ImmediateUserRequiredTask");
            Check(!AutoSimHelper.ComputeEffectiveHasImmediateTask(true, null, "CanContinue", 0, false, false, 0), "CanContinue + grouping=0 + no priority msg + 0 buttons is NOT an active task");
            Check(!AutoSimHelper.ComputeEffectiveHasImmediateTask(true, true, "Messages", 0, false, true, 0), "Already responded news with 0 remaining buttons is NOT an active task");
            Check(AutoSimHelper.ComputeEffectiveHasImmediateTask(true, true, "NeedAction", 1, true, false, 2), "Active NeedAction priority message with IsValid=true and 2 buttons IS an active task");
            Check(AutoSimHelper.ComputeEffectiveHasImmediateTask(true, true, "CanContinue", 0, true, false, 2), "Active priority message with IsValid=true and 2 buttons IS an active task");
            Check(!AutoSimHelper.ComputeEffectiveHasImmediateTask(false, true, "CanContinue", 0, false, false, 0), "HasTask=false is never an active task");
        }

        private static void TestClubKitFieldInclusionHelper()
        {
            Equal(true, KitTableExclusionHelper.IsIncludedClubKitFieldType(KitTableExclusionHelper.FieldTypeColor), "kit colour included");
            Equal(true, KitTableExclusionHelper.IsIncludedClubKitFieldType(KitTableExclusionHelper.FieldTypeKitStyle), "kit style (33) included");
            Equal(true, KitTableExclusionHelper.IsIncludedClubKitFieldType(1), "kit integer included");
            Equal(true, KitTableExclusionHelper.IsIncludedClubKitFieldType(3), "kit bool included");
            Equal(false, KitTableExclusionHelper.IsIncludedClubKitFieldType(KitTableExclusionHelper.FieldTypeList), "kit list handled separately");
            Equal(false, KitTableExclusionHelper.IsIncludedClubKitFieldType(KitTableExclusionHelper.FieldTypeColoursExample), "colours_example excluded");
            Equal(false, KitTableExclusionHelper.IsIncludedClubKitFieldType(KitTableExclusionHelper.FieldTypeDbRecord), "dbrecord excluded");
            Equal(false, KitTableExclusionHelper.IsIncludedClubKitFieldType(null), "null fieldType excluded");
        }
    }
}
