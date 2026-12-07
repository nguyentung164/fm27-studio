using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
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

        private static void TestPluginVersionAndCapabilities()
        {
            Equal("6.0.2", Plugin.BridgeVersion, "Plugin.BridgeVersion is 6.0.2");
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
    }
}
