using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace FM27StudioBridge
{
    internal enum PersonRamClass
    {
        Unknown = 0,
        ActualPlayer = 1,
        PlayerAndNonPlayer = 2,
        ActualNonPlayer = 3,
        HumanNonPlayer = 4
    }

    internal enum RamFieldTargetBase
    {
        ActualPlayerBase = 0,
        ActualNonPlayerBase = 1,
        PersonBase = 2
    }

    internal enum RamFieldEncoding
    {
        ByteDirect = 0,
        ByteScaledPlayer = 1,
        ByteScaledNonPlayer = 2,
        Int16Direct = 3
    }

    internal sealed class RamFieldSpec
    {
        public string CanonicalKey;
        public RamFieldTargetBase TargetBase;
        public int Offset;
        public RamFieldEncoding Encoding;
        public int MinValue;
        public int MaxValue;
        public bool IsHighEntropyFingerprint;

        public RamFieldSpec(
            string canonicalKey,
            RamFieldTargetBase targetBase,
            int offset,
            RamFieldEncoding encoding,
            int minValue,
            int maxValue,
            bool isHighEntropyFingerprint = false)
        {
            CanonicalKey = canonicalKey;
            TargetBase = targetBase;
            Offset = offset;
            Encoding = encoding;
            MinValue = minValue;
            MaxValue = maxValue;
            IsHighEntropyFingerprint = isHighEntropyFingerprint;
        }
    }

    internal static class RamFieldCodec
    {
        public static int Clamp(int value, int min, int max)
        {
            if (value < min) return min;
            if (value > max) return max;
            return value;
        }

        // Exact FM27 formula verified from game_plugin.dll:
        // imul eax, 0x6667; add eax, 0xCCCE; sar eax, 17 -> (raw + 2) / 5 clamped to [1..20]
        public static int DecodeScaledByte(byte raw)
        {
            int v = ((int)raw + 2) / 5;
            return Clamp(v, 1, 20);
        }

        public static byte EncodeScaledByte(int displayValue)
        {
            int clamped = Clamp(displayValue, 1, 20);
            int scaled = clamped * 5;
            return (byte)Clamp(scaled, 1, 100);
        }

        public static int DecodeFieldValue(RamFieldSpec spec, int rawValue, bool isScaledFlagSet)
        {
            switch (spec.Encoding)
            {
                case RamFieldEncoding.ByteScaledPlayer:
                case RamFieldEncoding.ByteScaledNonPlayer:
                    return isScaledFlagSet
                        ? DecodeScaledByte((byte)(rawValue & 0xFF))
                        : (rawValue & 0xFF);
                case RamFieldEncoding.ByteDirect:
                    return rawValue & 0xFF;
                case RamFieldEncoding.Int16Direct:
                    return (short)rawValue;
                default:
                    return rawValue;
            }
        }

        public static int EncodeFieldValue(RamFieldSpec spec, int requestedValue, bool isScaledFlagSet, out int clampedDisplayValue)
        {
            clampedDisplayValue = Clamp(requestedValue, spec.MinValue, spec.MaxValue);
            switch (spec.Encoding)
            {
                case RamFieldEncoding.ByteScaledPlayer:
                case RamFieldEncoding.ByteScaledNonPlayer:
                    return isScaledFlagSet
                        ? EncodeScaledByte(clampedDisplayValue)
                        : (byte)Clamp(clampedDisplayValue, 1, 20);
                case RamFieldEncoding.ByteDirect:
                    return (byte)Clamp(clampedDisplayValue, 0, 255);
                case RamFieldEncoding.Int16Direct:
                    return (short)Clamp(clampedDisplayValue, short.MinValue, short.MaxValue);
                default:
                    return clampedDisplayValue;
            }
        }

        // Hard Pre-Write Raw Domain Sanity Gate for Person/Player/Staff RAM writes:
        // Inspects the UN-CLAMPED raw byte/int16 in memory before writing so pointer bytes (e.g. 0xB0, 0xC8)
        // or shifted struct offsets can NEVER be overwritten (even if DecodeScaledByte would have clamped them to 20!).
        public static bool IsLiveRawValueSaneForWrite(RamFieldSpec spec, int rawValue, bool isScaledFlagSet)
        {
            if (spec == null) return false;
            switch (spec.Encoding)
            {
                case RamFieldEncoding.ByteScaledPlayer:
                case RamFieldEncoding.ByteScaledNonPlayer:
                {
                    int b = rawValue & 0xFF;
                    return isScaledFlagSet ? (b <= 105) : (b <= 22);
                }
                case RamFieldEncoding.ByteDirect:
                {
                    int b = rawValue & 0xFF;
                    int maxAllowed = Math.Min(255, spec.MaxValue + 2);
                    return b <= maxAllowed;
                }
                case RamFieldEncoding.Int16Direct:
                {
                    short s = (short)rawValue;
                    string key = spec.CanonicalKey ?? "";
                    if (key == "player_ca" || key == "player_pa" || key == "staff_ca" || key == "staff_pa")
                        return s >= -15 && s <= 205; // includes dynamic negative PA (-10..-1) and 0
                    if (key == "height")
                        return s == 0 || (s >= 120 && s <= 240);
                    if (key == "fatigue")
                        return s >= -2000 && s <= 3000;
                    if (key == "condition" || key == "sharpness")
                        return s >= -500 && s <= 10500;
                    if (key.EndsWith("_rep", StringComparison.Ordinal))
                        return s >= -100 && s <= 10500;
                    return s >= spec.MinValue - 250 && s <= spec.MaxValue + 250;
                }
                default:
                    return true;
            }
        }

        public static bool TryParseStrictInt(string raw, out int value)
        {
            value = 0;
            if (string.IsNullOrWhiteSpace(raw)) return false;
            string s = raw.Trim();
            if (int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out value))
                return true;
            // Handle occasional "17.0" / "10000.0" formatting from numeric fields
            if (double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double d)
                && !double.IsNaN(d) && !double.IsInfinity(d)
                && Math.Abs(d - Math.Round(d)) < 1e-6
                && d >= int.MinValue && d <= int.MaxValue)
            {
                value = (int)Math.Round(d);
                return true;
            }
            return false;
        }
    }

    internal static class RamFieldRegistry
    {
        // Verified offsets from game_plugin.dll disassembly (FM27):
        // - db::ACTUAL_PLAYER (ap = fullObj):
        //     +0x148: db::PLAYING_DATA (vtable verified via RTTI!)
        //     +0x150: uint8[69] attributes/positions/feet/hidden
        //     +0x22E: int16 Height (150..212)
        //     +0x258: int16 Condition (0..10000)
        //     +0x25A: int16 Fatigue (-500..1000)
        //     +0x25C: int16 Sharpness (0..10000)
        //     +0x25E: int16 HomeReputation (0..10000)
        //     +0x260: int16 CurrentReputation (0..10000)
        //     +0x262: int16 WorldReputation (0..10000)
        //     +0x264: int16 CurrentAbility (1..200)
        //     +0x266: int16 PotentialAbility (1..200)
        //     +0x26C: uint8 Morale (0..20)
        //     +0x278: sbyte ScaleFlag (< 0 => 1..100 scaled for PLAYING_DATA[15..68])
        // - db::PERSON (personPtr):
        //     +0x08: int32 DbIndex
        //     +0x0C: int32 UniqueId
        //     +0x48..0x4F: 8 Personality bytes (Adaptability, Ambition, Loyalty, Pressure, Professionalism, Sportsmanship, Temperament, Controversy)
        // - db::ACTUAL_NON_PLAYER & db::HUMAN_NON_PLAYER (np = fullObj):
        //     +0xEB: byte ScaleFlags (bit 0 => 1..100 scaled for SCALED staff attributes)
        //     +0xD4: int16 HomeReputation, +0xD6: int16 CurrentReputation, +0xD8: int16 WorldReputation
        //     +0xDA: int16 CurrentAbility, +0xDC: int16 PotentialAbility

        public const int ActualPlayerPlayingDataVtableOffset = 0x148;
        public const int ActualPlayerAttrBaseOffset = 0x150;
        public const int ActualPlayerScaleFlagOffset = 0x278;
        public const int NonPlayerScaleFlagOffset = 0xEB;

        private static readonly Dictionary<string, RamFieldSpec> _playerPositionSpecs;
        private static readonly Dictionary<string, RamFieldSpec> _playerGeneralSpecs;
        private static readonly Dictionary<string, RamFieldSpec> _playerFitnessSpecs;
        private static readonly Dictionary<string, RamFieldSpec> _personalitySpecs;
        private static readonly Dictionary<string, RamFieldSpec> _staffCoachingSpecs;
        private static readonly Dictionary<string, RamFieldSpec> _staffMentalKnowledgeMedicalSpecs;
        private static readonly Dictionary<string, RamFieldSpec> _staffTendencySpecs;
        private static readonly Dictionary<string, RamFieldSpec> _staffAbilityRepSpecs;

        static RamFieldRegistry()
        {
            _playerPositionSpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);
            _playerGeneralSpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);
            _playerFitnessSpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);
            _personalitySpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);
            _staffCoachingSpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);
            _staffMentalKnowledgeMedicalSpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);
            _staffTendencySpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);
            _staffAbilityRepSpecs = new Dictionary<string, RamFieldSpec>(StringComparer.Ordinal);

            // ---- 1. Player Positions (PLAYING_DATA[0..14], ALWAYS direct 1..20) ----
            AddPlayerPos(0, "pos_gk", "goalkeeper", "thủ môn");
            AddPlayerPos(1, "pos_sw", "sweeper", "libero", "hậu vệ quét");
            AddPlayerPos(2, "pos_dl", "hậu vệ trái", "defender (left)", "defender left", "left back");
            AddPlayerPos(3, "pos_dc", "hậu vệ trung tâm", "defender (centre)", "defender (center)", "defender centre", "defender center");
            AddPlayerPos(4, "pos_dr", "hậu vệ phải", "defender (right)", "defender right", "right back");
            AddPlayerPos(5, "pos_dm", "dm", "defensive midfielder", "tiền vệ phòng ngự");
            AddPlayerPos(6, "pos_ml", "tiền vệ trái", "midfielder (left)", "midfielder left");
            AddPlayerPos(7, "pos_mc", "tiền vệ trung tâm", "midfielder (centre)", "midfielder (center)", "midfielder centre", "midfielder center");
            AddPlayerPos(8, "pos_mr", "tiền vệ phải", "midfielder (right)", "midfielder right");
            AddPlayerPos(9, "pos_aml", "tiền vệ tấn công trái", "attacking midfielder (left)", "attacking midfielder left");
            AddPlayerPos(10, "pos_amc", "tiền vệ tấn công trung tâm", "attacking midfielder (centre)", "attacking midfielder (center)", "attacking midfielder centre", "attacking midfielder center");
            AddPlayerPos(11, "pos_amr", "tiền vệ tấn công phải", "attacking midfielder (right)", "attacking midfielder right");
            AddPlayerPos(12, "pos_st", "tiền đạo", "striker", "striker (centre)", "striker (center)");
            AddPlayerPos(13, "pos_wbl", "hậu vệ cánh trái", "wing back (left)", "wing back left");
            AddPlayerPos(14, "pos_wbr", "hậu vệ cánh phải", "wing back (right)", "wing back right");

            // Feet live inside "Vị trí" / "Positions" section, indices 39 & 40 (SCALED by ActualPlayerScaleFlag!)
            var leftFoot = new RamFieldSpec("left_foot", RamFieldTargetBase.ActualPlayerBase, ActualPlayerAttrBaseOffset + 39, RamFieldEncoding.ByteScaledPlayer, 1, 20);
            var rightFoot = new RamFieldSpec("right_foot", RamFieldTargetBase.ActualPlayerBase, ActualPlayerAttrBaseOffset + 40, RamFieldEncoding.ByteScaledPlayer, 1, 20);
            Register(_playerPositionSpecs, leftFoot, "chân trái", "left foot");
            Register(_playerPositionSpecs, rightFoot, "chân phải", "right foot");
            Register(_playerGeneralSpecs, leftFoot, "chân trái", "left foot");
            Register(_playerGeneralSpecs, rightFoot, "chân phải", "right foot");

            // ---- 2. Player Attributes & Player Hidden (PLAYING_DATA[15..68], SCALED by ActualPlayerScaleFlag) ----
            AddPlayerAttr(15, "crossing", "tạt bóng", "crossing");
            AddPlayerAttr(16, "dribbling", "rê bóng", "dribbling");
            AddPlayerAttr(17, "finishing", "dứt điểm", "finishing");
            AddPlayerAttr(18, "heading", "đánh đầu", "heading");
            AddPlayerAttr(19, "long_shots", "sút xa", "long shots");
            AddPlayerAttr(20, "marking", "kèm người", "marking");
            AddPlayerAttr(21, "off_the_ball", "chạy chỗ", "off the ball", "movement");
            AddPlayerAttr(22, "passing", "chuyền bóng", "passing");
            AddPlayerAttr(23, "penalty_taking", "đá phạt đền", "penalty taking");
            AddPlayerAttr(24, "tackling", "tắc bóng", "tackling");
            AddPlayerAttr(25, "vision", "tầm nhìn", "vision");
            AddPlayerAttr(26, "handling", "bắt bóng", "handling");
            AddPlayerAttr(27, "aerial_reach", "tầm với trên không", "aerial reach");
            AddPlayerAttr(28, "command_of_area", "chỉ huy vòng cấm", "command of area");
            AddPlayerAttr(29, "communication", "giao tiếp", "communication");
            AddPlayerAttr(30, "kicking", "phát bóng", "kicking");
            AddPlayerAttr(31, "throwing", "ném bóng", "throwing");
            AddPlayerAttr(32, "anticipation", "phán đoán", "anticipation");
            AddPlayerAttr(33, "decisions", "ra quyết định", "decisions");
            AddPlayerAttr(34, "one_on_ones", "đối mặt", "one on ones");
            AddPlayerAttr(35, "positioning", "chọn vị trí", "positioning");
            AddPlayerAttr(36, "reflexes", "phản xạ", "reflexes");
            AddPlayerAttr(37, "first_touch", "bước một", "first touch");
            AddPlayerAttr(38, "technique", "kỹ thuật", "technique");
            AddPlayerAttr(41, "flair", "ngẫu hứng", "flair");
            AddPlayerAttr(42, "corners", "phạt góc", "corners");
            AddPlayerAttr(43, "teamwork", "tinh thần đồng đội", "teamwork");
            AddPlayerAttr(44, "work_rate", "chăm chỉ", "work rate");
            AddPlayerAttr(45, "long_throws", "ném biên", "long throws");
            AddPlayerAttr(46, "eccentricity", "độ lập dị", "eccentricity");
            AddPlayerAttr(47, "rushing_out", "băng ra (xu hướng)", "băng ra", "rushing out (tendency)", "rushing out");
            AddPlayerAttr(48, "punching", "đấm bóng (xu hướng)", "đấm bóng", "punching (tendency)", "punching", "tendency to punch");
            AddPlayerAttr(49, "acceleration", "tăng tốc", "acceleration");
            AddPlayerAttr(50, "free_kick_taking", "đá phạt", "free kick taking", "free kicks");
            AddPlayerAttr(51, "strength", "sức mạnh", "strength");
            AddPlayerAttr(52, "stamina", "thể lực", "stamina");
            AddPlayerAttr(53, "pace", "tốc độ", "pace");
            AddPlayerAttr(54, "jumping_reach", "khả năng bật cao", "jumping reach");
            AddPlayerAttr(55, "leadership", "thủ lĩnh", "leadership");
            AddPlayerAttr(56, "dirtiness", "độ chơi bẩn", "dirtiness");
            AddPlayerAttr(57, "balance", "thăng bằng", "balance");
            AddPlayerAttr(58, "bravery", "dũng cảm", "bravery");
            AddPlayerAttr(59, "consistency", "sự ổn định", "consistency");
            AddPlayerAttr(60, "aggression", "quyết liệt", "aggression");
            AddPlayerAttr(61, "agility", "linh hoạt", "agility");
            AddPlayerAttr(62, "important_matches", "các trận cầu quan trọng", "important matches");
            AddPlayerAttr(63, "injury_proneness", "khả năng chấn thương", "injury proneness");
            AddPlayerAttr(64, "versatility", "đa năng", "versatility");
            AddPlayerAttr(65, "natural_fitness", "thể lực tự nhiên", "natural fitness");
            AddPlayerAttr(66, "determination", "quyết tâm", "determination");
            AddPlayerAttr(67, "composure", "bình tĩnh", "composure");
            AddPlayerAttr(68, "concentration", "tập trung", "concentration");

            // ---- 3. Player Scalar Fields (ACTUAL_PLAYER) ----
            Register(_playerGeneralSpecs, new RamFieldSpec("height", RamFieldTargetBase.ActualPlayerBase, 0x22E, RamFieldEncoding.Int16Direct, 150, 212, true),
                "chiều cao", "height");
            Register(_playerGeneralSpecs, new RamFieldSpec("player_home_rep", RamFieldTargetBase.ActualPlayerBase, 0x25E, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "danh tiếng trong nước", "home reputation", "home_rep", "player_home_rep");
            Register(_playerGeneralSpecs, new RamFieldSpec("player_current_rep", RamFieldTargetBase.ActualPlayerBase, 0x260, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "danh tiếng hiện tại", "current reputation", "current_rep", "player_current_rep");
            Register(_playerGeneralSpecs, new RamFieldSpec("player_world_rep", RamFieldTargetBase.ActualPlayerBase, 0x262, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "danh tiếng thế giới", "world reputation", "world_rep", "player_world_rep");
            Register(_playerGeneralSpecs, new RamFieldSpec("player_ca", RamFieldTargetBase.ActualPlayerBase, 0x264, RamFieldEncoding.Int16Direct, 1, 200, true),
                "năng lực hiện tại", "current ability", "ca", "player_ca", "playercurrentability");
            Register(_playerGeneralSpecs, new RamFieldSpec("player_pa", RamFieldTargetBase.ActualPlayerBase, 0x266, RamFieldEncoding.Int16Direct, 1, 200, true),
                "tiềm năng", "năng lực tiềm năng", "potential ability", "pa", "player_pa", "playerpotentialability");

            Register(_playerFitnessSpecs, new RamFieldSpec("sharpness", RamFieldTargetBase.ActualPlayerBase, 0x258, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "độ bén trận đấu", "độ sắc bén", "match sharpness", "sharpness");
            Register(_playerFitnessSpecs, new RamFieldSpec("fatigue", RamFieldTargetBase.ActualPlayerBase, 0x25A, RamFieldEncoding.Int16Direct, -500, 1000, true),
                "mệt mỏi", "fatigue");
            Register(_playerFitnessSpecs, new RamFieldSpec("condition", RamFieldTargetBase.ActualPlayerBase, 0x25C, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "thể trạng chung", "thể trạng", "condition", "overall condition", "match condition");
            Register(_playerFitnessSpecs, new RamFieldSpec("morale", RamFieldTargetBase.ActualPlayerBase, 0x26C, RamFieldEncoding.ByteDirect, 0, 20),
                "tinh thần", "morale");

            // ---- 4. PERSON Personality Hidden Attributes (personPtr + 0x70..0x77, ALWAYS direct 1..20) ----
            Register(_personalitySpecs, new RamFieldSpec("adaptability", RamFieldTargetBase.PersonBase, 0x70, RamFieldEncoding.ByteDirect, 1, 20),
                "khả năng thích nghi", "adaptability");
            Register(_personalitySpecs, new RamFieldSpec("ambition", RamFieldTargetBase.PersonBase, 0x71, RamFieldEncoding.ByteDirect, 1, 20),
                "tham vọng", "ambition");
            Register(_personalitySpecs, new RamFieldSpec("loyalty", RamFieldTargetBase.PersonBase, 0x72, RamFieldEncoding.ByteDirect, 1, 20),
                "lòng trung thành", "loyalty");
            Register(_personalitySpecs, new RamFieldSpec("pressure", RamFieldTargetBase.PersonBase, 0x73, RamFieldEncoding.ByteDirect, 1, 20),
                "áp lực", "khả năng chịu áp lực", "chịu áp lực", "pressure");
            Register(_personalitySpecs, new RamFieldSpec("professionalism", RamFieldTargetBase.PersonBase, 0x74, RamFieldEncoding.ByteDirect, 1, 20),
                "sự chuyên nghiệp", "chuyên nghiệp", "professionalism");
            Register(_personalitySpecs, new RamFieldSpec("sportsmanship", RamFieldTargetBase.PersonBase, 0x75, RamFieldEncoding.ByteDirect, 1, 20),
                "tinh thần thể thao", "sportsmanship");
            Register(_personalitySpecs, new RamFieldSpec("temperament", RamFieldTargetBase.PersonBase, 0x76, RamFieldEncoding.ByteDirect, 1, 20),
                "khí chất", "tính khí", "temperament");
            Register(_personalitySpecs, new RamFieldSpec("controversy", RamFieldTargetBase.PersonBase, 0x77, RamFieldEncoding.ByteDirect, 1, 20),
                "gây tranh cãi", "controversy");

            // ---- 5. Staff / Manager Attributes (ACTUAL_NON_PLAYER & HUMAN_NON_PLAYER, np = fullObj) ----
            // Coaching
            AddStaffScaled(_staffCoachingSpecs, 0x32, "staff_attacking", "tấn công", "attacking", "coaching attacking");
            AddStaffScaled(_staffCoachingSpecs, 0x33, "staff_defending", "phòng ngự", "defending", "coaching defending");
            AddStaffScaled(_staffCoachingSpecs, 0x34, "staff_fitness", "thể lực", "fitness", "coaching fitness");
            AddStaffScaled(_staffCoachingSpecs, 0x2B, "staff_goalkeepers", "thủ môn", "goalkeepers", "goalkeeping", "goalkeeping coaching", "gk shot stopping");
            AddStaffScaled(_staffCoachingSpecs, 0x35, "staff_mental_ball_control", "kiểm soát bóng", "mental", "ball control", "possession");
            AddStaffScaled(_staffCoachingSpecs, 0x36, "staff_technical", "kỹ thuật", "technical", "coaching technical");
            AddStaffScaled(_staffCoachingSpecs, 0x37, "staff_tactical", "chiến thuật", "tactical", "coaching tactical");
            AddStaffScaled(_staffCoachingSpecs, 0x43, "staff_set_pieces", "tình huống cố định", "set pieces", "coaching set pieces");
            AddStaffDirect(_staffCoachingSpecs, 0x1C, "staff_youngsters", "làm việc với cầu thủ trẻ", "working with youngsters", "working with youngster");

            // Mental, Knowledge, Medical
            AddStaffDirect(_staffMentalKnowledgeMedicalSpecs, 0x14, "staff_discipline", "quyền hạn", "level of discipline", "discipline", "authority");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x1D, "staff_determination", "quyết tâm", "determination");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x2E, "staff_man_management", "quản lý nhân sự", "man management", "people management");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x2F, "staff_motivating", "khả năng tạo động lực", "motivating");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x2C, "staff_jpa", "đánh giá khả năng cầu thủ", "judging player ability");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x2D, "staff_jpp", "đánh giá tiềm năng cầu thủ", "judging player potential");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x42, "staff_jsa", "đánh giá năng lực nhân viên", "judging staff ability");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x41, "staff_negotiating", "đàm phán", "negotiating");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x31, "staff_tactical_knowledge", "kiến thức chiến thuật", "tactical knowledge");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x3C, "staff_analysing_data", "phân tích dữ liệu", "analysing data", "analyzing data");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x30, "staff_physiotherapy", "vật lý trị liệu", "physiotherapy");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x3F, "staff_sports_science", "khoa học thể thao", "sports science");
            AddStaffScaled(_staffMentalKnowledgeMedicalSpecs, 0x3B, "staff_versatility", "đa năng", "versatility");

            // Tendencies (ALL direct 1..20, restricted strictly to "Xu hướng" / "Tendencies" path)
            AddStaffDirect(_staffTendencySpecs, 0x10, "tend_attacking", "tấn công", "attacking");
            AddStaffDirect(_staffTendencySpecs, 0x11, "tend_business", "kinh doanh", "business");
            AddStaffDirect(_staffTendencySpecs, 0x13, "tend_directness", "sự trực diện", "directness");
            AddStaffDirect(_staffTendencySpecs, 0x16, "tend_interference", "sự can thiệp", "interference");
            AddStaffDirect(_staffTendencySpecs, 0x19, "tend_patience", "sự kiên nhẫn", "patience");
            AddStaffDirect(_staffTendencySpecs, 0x1B, "tend_resources", "nguồn lực", "resources");
            AddStaffDirect(_staffTendencySpecs, 0x1E, "tend_buying_players", "mua cầu thủ", "buying players");
            AddStaffDirect(_staffTendencySpecs, 0x1F, "tend_mind_games", "đòn tâm lý", "mind games");
            AddStaffDirect(_staffTendencySpecs, 0x23, "tend_depth", "hàng phòng ngự", "depth");
            AddStaffDirect(_staffTendencySpecs, 0x25, "tend_flexibility", "sự linh hoạt", "flexibility");
            AddStaffDirect(_staffTendencySpecs, 0x27, "tend_rotation", "xoay tua đội hình", "squad rotation");
            AddStaffDirect(_staffTendencySpecs, 0x28, "tend_tempo", "nhịp độ", "tempo");
            AddStaffDirect(_staffTendencySpecs, 0x29, "tend_width", "chiều rộng", "width");

            // Staff Ability & Reputations (int16)
            Register(_staffAbilityRepSpecs, new RamFieldSpec("staff_home_rep", RamFieldTargetBase.ActualNonPlayerBase, 0xD4, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "danh tiếng trong nước", "home reputation", "home_rep", "staff_home_rep");
            Register(_staffAbilityRepSpecs, new RamFieldSpec("staff_current_rep", RamFieldTargetBase.ActualNonPlayerBase, 0xD6, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "danh tiếng hiện tại", "current reputation", "current_rep", "staff_current_rep");
            Register(_staffAbilityRepSpecs, new RamFieldSpec("staff_world_rep", RamFieldTargetBase.ActualNonPlayerBase, 0xD8, RamFieldEncoding.Int16Direct, 0, 10000, true),
                "danh tiếng thế giới", "world reputation", "world_rep", "staff_world_rep");
            Register(_staffAbilityRepSpecs, new RamFieldSpec("staff_ca", RamFieldTargetBase.ActualNonPlayerBase, 0xDA, RamFieldEncoding.Int16Direct, 1, 200, true),
                "năng lực hiện tại", "current ability", "ca", "staff_ca", "nonplayercurrentability");
            Register(_staffAbilityRepSpecs, new RamFieldSpec("staff_pa", RamFieldTargetBase.ActualNonPlayerBase, 0xDC, RamFieldEncoding.Int16Direct, 1, 200, true),
                "tiềm năng", "năng lực tiềm năng", "potential ability", "pa", "staff_pa", "nonplayerpotentialability");
        }

        private static void AddPlayerPos(int index, string key, params string[] names)
        {
            var spec = new RamFieldSpec(key, RamFieldTargetBase.ActualPlayerBase, ActualPlayerAttrBaseOffset + index, RamFieldEncoding.ByteDirect, 1, 20);
            Register(_playerPositionSpecs, spec, names);
            Register(_playerPositionSpecs, spec, key);
        }

        private static void AddPlayerAttr(int index, string key, params string[] names)
        {
            var spec = new RamFieldSpec(key, RamFieldTargetBase.ActualPlayerBase, ActualPlayerAttrBaseOffset + index, RamFieldEncoding.ByteScaledPlayer, 1, 20);
            Register(_playerGeneralSpecs, spec, names);
            Register(_playerGeneralSpecs, spec, key);
        }

        private static void AddStaffScaled(Dictionary<string, RamFieldSpec> dict, int offset, string key, params string[] names)
        {
            var spec = new RamFieldSpec(key, RamFieldTargetBase.ActualNonPlayerBase, offset, RamFieldEncoding.ByteScaledNonPlayer, 1, 20);
            Register(dict, spec, names);
            Register(dict, spec, key);
        }

        private static void AddStaffDirect(Dictionary<string, RamFieldSpec> dict, int offset, string key, params string[] names)
        {
            var spec = new RamFieldSpec(key, RamFieldTargetBase.ActualNonPlayerBase, offset, RamFieldEncoding.ByteDirect, 1, 20);
            Register(dict, spec, names);
            Register(dict, spec, key);
        }

        public static bool IsHumanManagerLockedZeroSpec(RamFieldSpec spec)
        {
            if (spec == null || string.IsNullOrEmpty(spec.CanonicalKey)) return false;
            switch (spec.CanonicalKey)
            {
                case "staff_negotiating":
                case "staff_tactical_knowledge":
                case "staff_physiotherapy":
                case "staff_sports_science":
                    return true;
                default:
                    return false;
            }
        }

        private static void Register(Dictionary<string, RamFieldSpec> dict, RamFieldSpec spec, params string[] names)
        {
            for (int i = 0; i < names.Length; i++)
            {
                string norm = NormalizeLabel(names[i]);
                if (!string.IsNullOrEmpty(norm))
                    dict[norm] = spec;
            }
        }

        public static string NormalizeLabel(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string trimmed = raw.Trim().ToLowerInvariant();
            if (trimmed.IndexOf("  ", StringComparison.Ordinal) < 0 && trimmed.IndexOf('\t') < 0)
                return trimmed;
            var sb = new StringBuilder(trimmed.Length);
            bool prevSpace = false;
            for (int i = 0; i < trimmed.Length; i++)
            {
                char ch = trimmed[i];
                if (char.IsWhiteSpace(ch))
                {
                    if (!prevSpace) { sb.Append(' '); prevSpace = true; }
                }
                else
                {
                    sb.Append(ch);
                    prevSpace = false;
                }
            }
            return sb.ToString();
        }

        private static bool PathContains(string normPath, string token)
        {
            return !string.IsNullOrEmpty(normPath) && normPath.IndexOf(token, StringComparison.Ordinal) >= 0;
        }

        public static RamFieldSpec Resolve(string sectionGroup, string pathLabel, string fieldName, PersonRamClass ramClass)
        {
            if (ramClass == PersonRamClass.Unknown) return null;
            string name = NormalizeLabel(fieldName);
            if (string.IsNullOrEmpty(name)) return null;

            string group = (sectionGroup ?? "").Trim();
            string path = NormalizeLabel(pathLabel);

            // Never touch contracts, staff roles, player traits, national team caps, or recommended CA
            if (PathContains(path, "hợp đồng") || PathContains(path, "contract")
                || PathContains(path, "điều khoản") || PathContains(path, "clause")
                || PathContains(path, "vai trò nhân viên") || PathContains(path, "staff role")
                || PathContains(path, "đặc điểm") || PathContains(path, "trait")
                || PathContains(path, "quốc gia") || PathContains(path, "nation"))
            {
                return null;
            }

            if (name == "khả năng hiện tại được đề xuất" || name == "recommended current ability")
                return null;

            // Personality hidden attributes (personPtr + 0x48..0x4F) are shared across ALL Person subclasses!
            if (_personalitySpecs.TryGetValue(name, out var personalitySpec))
                return personalitySpec;

            bool isStaffGroup = string.Equals(group, "StaffDetailsSections", StringComparison.OrdinalIgnoreCase);
            bool isPlayerGroup = string.Equals(group, "PlayerAttributeSections", StringComparison.OrdinalIgnoreCase);
            bool isGeneralDetails = path == "chi tiết" || path == "details" || path == "general"
                || (string.Equals(group, "Sections", StringComparison.OrdinalIgnoreCase)
                    && (string.IsNullOrEmpty(path) || PathContains(path, "chi tiết") || PathContains(path, "details")));

            bool hasPlayerStruct = ramClass == PersonRamClass.ActualPlayer || ramClass == PersonRamClass.PlayerAndNonPlayer;
            bool hasNonPlayerStruct = ramClass == PersonRamClass.ActualNonPlayer || ramClass == PersonRamClass.HumanNonPlayer;

            // ---- Staff / Manager Branch ----
            if (isStaffGroup || (!isPlayerGroup && hasNonPlayerStruct && !hasPlayerStruct))
            {
                if (!hasNonPlayerStruct) return null;

                if (PathContains(path, "xu hướng") || PathContains(path, "tendenc"))
                {
                    return _staffTendencySpecs.TryGetValue(name, out var tSpec) ? tSpec : null;
                }

                if (PathContains(path, "năng lực") || PathContains(path, "ability")
                    || PathContains(path, "danh tiếng") || PathContains(path, "reputation"))
                {
                    if (_staffAbilityRepSpecs.TryGetValue(name, out var arSpec)) return arSpec;
                }

                // Distinguish Coaching ("huấn luyện" without "tinh thần") vs Mental/Knowledge/Medical
                bool isCoachingSub = (PathContains(path, "huấn luyện") && !PathContains(path, "huấn luyện tinh thần"))
                    || (PathContains(path, "coaching") && !PathContains(path, "mental"));
                if (isCoachingSub)
                {
                    if (_staffCoachingSpecs.TryGetValue(name, out var cSpec)) return cSpec;
                }

                if (_staffMentalKnowledgeMedicalSpecs.TryGetValue(name, out var mkSpec)) return mkSpec;
                if (_staffCoachingSpecs.TryGetValue(name, out var cFallback)) return cFallback;
                if (_staffAbilityRepSpecs.TryGetValue(name, out var arFallback)) return arFallback;
                return null;
            }

            // ---- Player Branch ----
            if (!hasPlayerStruct) return null;

            // Position & Feet section ("Vị trí" / "Positions")
            if (PathContains(path, "vị trí") || PathContains(path, "position"))
            {
                return _playerPositionSpecs.TryGetValue(name, out var posSpec) ? posSpec : null;
            }

            // Condition / Sharpness / Fatigue / Morale section (Path ends with "thể lực" / "fitness" / "condition")
            bool isFitnessSection = path == "chỉ số > thể lực"
                || path.EndsWith("> thể lực", StringComparison.Ordinal)
                || path == "thể lực"
                || path == "fitness"
                || path == "condition"
                || path.EndsWith("> fitness", StringComparison.Ordinal)
                || path.EndsWith("> condition", StringComparison.Ordinal)
                || PathContains(path, "morale");
            if (isFitnessSection)
            {
                return _playerFitnessSpecs.TryGetValue(name, out var fitSpec) ? fitSpec : null;
            }

            // Avoid matching Vietnamese "thể lực" (Stamina) outside Physical section!
            if (name == "thể lực")
            {
                if (PathContains(path, "thể chất") || PathContains(path, "physical"))
                    return _playerGeneralSpecs.TryGetValue(name, out var stamSpec) ? stamSpec : null;
                return null;
            }

            // Height in Details section
            if (isGeneralDetails)
            {
                if (name == "chiều cao" || name == "height")
                    return _playerGeneralSpecs.TryGetValue(name, out var hSpec) ? hSpec : null;
                return null;
            }

            // General Player Technical / Mental / Physical / GK / Hidden / CA / PA / Reputations
            if (_playerGeneralSpecs.TryGetValue(name, out var genSpec))
                return genSpec;

            // Unambiguous Fitness / Morale scalar fields (Condition, Match Sharpness, Fatigue, Morale)
            // when called directly with empty/generic sectionGroup or path (e.g., Mass Edit / Direct RAM Batch)
            if (_playerFitnessSpecs.TryGetValue(name, out var directFitSpec))
                return directFitSpec;

            // Player Positions when called with empty path (e.g., Direct RAM Batch)
            if (string.IsNullOrEmpty(path) && _playerPositionSpecs.TryGetValue(name, out var directPosSpec))
                return directPosSpec;

            return null;
        }
    }

    internal struct PeSectionInfo
    {
        public string Name;
        public uint VirtualAddress;
        public uint VirtualSize;
        public uint RawOffset;
        public uint RawSize;
        public uint Characteristics;
    }

    internal interface IRamImageSource
    {
        bool IsVirtualLayout { get; }
        ulong ImageBase { get; }
        int ImageSize { get; }
        bool ReadBytes(long offsetOrRva, byte[] destination, int count);
    }

    internal sealed class ByteArrayPeImageSource : IRamImageSource
    {
        private readonly byte[] _data;
        public bool IsVirtualLayout { get; }
        public ulong ImageBase { get; }
        public int ImageSize => _data.Length;

        public ByteArrayPeImageSource(byte[] data, ulong imageBase, bool isVirtualLayout = false)
        {
            _data = data ?? Array.Empty<byte>();
            ImageBase = imageBase;
            IsVirtualLayout = isVirtualLayout;
        }

        public bool ReadBytes(long offsetOrRva, byte[] destination, int count)
        {
            if (offsetOrRva < 0 || count < 0 || destination == null || destination.Length < count) return false;
            if (offsetOrRva + count > _data.Length) return false;
            Buffer.BlockCopy(_data, (int)offsetOrRva, destination, 0, count);
            return true;
        }
    }

    internal sealed class FilePeImageSource : IRamImageSource, IDisposable
    {
        private readonly FileStream _fs;
        public bool IsVirtualLayout => false;
        public ulong ImageBase { get; }
        public int ImageSize { get; }

        public FilePeImageSource(string path)
        {
            _fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            ImageSize = (int)Math.Min(int.MaxValue, _fs.Length);
            // Read PE ImageBase from OptionalHeader
            byte[] hdr = new byte[0x400];
            _fs.Read(hdr, 0, hdr.Length);
            int peOff = BitConverter.ToInt32(hdr, 0x3C);
            if (peOff > 0 && peOff + 0x40 < hdr.Length)
                ImageBase = BitConverter.ToUInt64(hdr, peOff + 24 + 24);
            else
                ImageBase = 0x180000000UL;
        }

        public bool ReadBytes(long offsetOrRva, byte[] destination, int count)
        {
            if (offsetOrRva < 0 || count < 0 || destination == null || destination.Length < count) return false;
            if (offsetOrRva + count > _fs.Length) return false;
            _fs.Seek(offsetOrRva, SeekOrigin.Begin);
            int total = 0;
            while (total < count)
            {
                int n = _fs.Read(destination, total, count - total);
                if (n <= 0) return false;
                total += n;
            }
            return true;
        }

        public void Dispose()
        {
            _fs.Dispose();
        }
    }

    internal sealed class ProcessModuleImageSource : IRamImageSource
    {
        private readonly IntPtr _basePtr;
        public bool IsVirtualLayout => true;
        public ulong ImageBase => (ulong)_basePtr.ToInt64();
        public int ImageSize { get; }

        public ProcessModuleImageSource(IntPtr basePtr, int imageSize)
        {
            _basePtr = basePtr;
            ImageSize = imageSize;
        }

        public bool ReadBytes(long offsetOrRva, byte[] destination, int count)
        {
            if (_basePtr == IntPtr.Zero || offsetOrRva < 0 || count < 0 || destination == null || destination.Length < count)
                return false;
            if (offsetOrRva + count > ImageSize) return false;
            IntPtr src = new IntPtr(_basePtr.ToInt64() + offsetOrRva);
            if (!Win32RamAccessor.IsReadableRange(src, count)) return false;
            Marshal.Copy(src, destination, 0, count);
            return true;
        }
    }

    internal sealed class ResolvedGamePluginLayout
    {
        public bool IsValid;
        public string Error = "";
        public long ResolutionMs;
        public ulong ImageBase;
        public uint SizeOfImage;

        public uint DatabaseInstanceRva;
        public int PersonTableOffset;
        public int PersonTableVecOffset;

        public uint PersonDbTableVtableRva;
        public uint PlayingDataVtableRva;

        public uint ActualPlayerTypeDescRva;
        public uint ActualNonPlayerTypeDescRva;
        public uint HumanNonPlayerTypeDescRva;
        public uint PlayerAndNonPlayerTypeDescRva;

        // Extended multi-table RAM layout (v7.0 — CLUB, NATION, STADIUM, COMP)
        public int ClubTableOffset;
        public int ClubTableVecOffset;
        public uint ClubDbTableVtableRva;
        public uint ClubTypeDescRva;
        public uint ClubFinanceTypeDescRva;

        public int CompTableOffset;
        public int CompTableVecOffset;
        public uint CompDbTableVtableRva;
        public uint CompTypeDescRva;

        public int NationTableOffset;
        public int NationTableVecOffset;
        public uint NationDbTableVtableRva;
        public uint NationTypeDescRva;
        public uint NationalTeamContainerTypeDescRva;

        public int StadiumTableOffset;
        public int StadiumTableVecOffset;
        public uint StadiumDbTableVtableRva;
        public uint StadiumTypeDescRva;

        public int LanguageTableOffset;
        public int LanguageTableVecOffset;
        public int LanguageTableIndexVecOffset;
        public uint LanguageDbTableVtableRva;
        public uint LanguageTypeDescRva;

        // Phase 3 RAM tables & person intel RTTI (v7.1 — INJURY, CONTRACT hierarchy)
        public int InjuryTableOffset = -1;
        public int InjuryTableVecOffset;
        public int InjuryTableIndexVecOffset;
        public uint InjuryDbTableVtableRva;
        public uint InjuryTypeDescRva;

        public uint ContractTypeDescRva;
        public uint FullContractTypeDescRva;
        public uint BasicContractTypeDescRva;
        public uint LoanContractTypeDescRva;

        public bool HasClubTable => ClubDbTableVtableRva != 0 && ClubTableOffset >= 0 && ClubTableVecOffset > 0;
        public bool HasCompTable => CompDbTableVtableRva != 0 && CompTableOffset >= 0 && CompTableVecOffset > 0;
        public bool HasNationTable => NationDbTableVtableRva != 0 && NationTableOffset >= 0 && NationTableVecOffset > 0;
        public bool HasStadiumTable => StadiumDbTableVtableRva != 0 && StadiumTableOffset >= 0 && StadiumTableVecOffset > 0;
        public bool HasLanguageTable => LanguageDbTableVtableRva != 0 && LanguageTableOffset >= 0
            && (LanguageTableIndexVecOffset > 0 || LanguageTableVecOffset > 0);
        public bool HasInjuryTable => InjuryDbTableVtableRva != 0 && InjuryTableOffset >= 0
            && (InjuryTableIndexVecOffset > 0 || InjuryTableVecOffset > 0);
    }

    internal static class GamePluginPeResolver
    {
        private const string RttiPersonTable = ".?AV?$DATABASE_TABLE@VPERSON@db@@@db@@";
        private const string RttiPlayingData = ".?AVPLAYING_DATA@db@@";
        private const string RttiActualPlayer = ".?AVACTUAL_PLAYER@db@@";
        private const string RttiActualNonPlayer = ".?AVACTUAL_NON_PLAYER@db@@";
        private const string RttiHumanNonPlayer = ".?AVHUMAN_NON_PLAYER@db@@";
        private const string RttiPlayerAndNonPlayer = ".?AVACTUAL_PLAYER_AND_NON_PLAYER@db@@";

        // Extended multi-table RTTI signatures
        private const string RttiClubTable = ".?AV?$DATABASE_TABLE@VCLUB@db@@@db@@";
        private const string RttiCompTable = ".?AV?$DATABASE_TABLE@VCOMP@db@@@db@@";
        private const string RttiNationTable = ".?AV?$DATABASE_TABLE@VNATION@db@@@db@@";
        private const string RttiStadiumTable = ".?AV?$DATABASE_TABLE@VSTADIUM@db@@@db@@";
        private const string RttiLanguageTable = ".?AV?$DATABASE_TABLE@VLANGUAGE@db@@@db@@";
        private const string RttiInjuryTable = ".?AV?$DATABASE_TABLE@VINJURY@db@@@db@@";
        private const string RttiClub = ".?AVCLUB@db@@";
        private const string RttiClubFinance = ".?AVCLUB_FINANCE@db@@";
        private const string RttiComp = ".?AVCOMP@db@@";
        private const string RttiNation = ".?AVNATION@db@@";
        private const string RttiNationalTeamContainer = ".?AVNATIONAL_TEAM_CONTAINER@db@@";
        private const string RttiStadium = ".?AVSTADIUM@db@@";
        private const string RttiLanguage = ".?AVLANGUAGE@db@@";
        private const string RttiInjury = ".?AVINJURY@db@@";
        private const string RttiContract = ".?AVCONTRACT@db@@";
        private const string RttiFullContract = ".?AVFULL_CONTRACT@db@@";
        private const string RttiBasicContract = ".?AVBASIC_CONTRACT@db@@";
        private const string RttiLoanContract = ".?AVLOAN_CONTRACT@db@@";

        public static ResolvedGamePluginLayout Resolve(IRamImageSource source)
        {
            var sw = Stopwatch.StartNew();
            var layout = new ResolvedGamePluginLayout();
            try
            {
                if (source == null)
                {
                    layout.Error = "Null PE image source";
                    return layout;
                }

                byte[] header = new byte[0x1000];
                if (!source.ReadBytes(0, header, header.Length))
                {
                    layout.Error = "Failed to read PE header";
                    return layout;
                }

                if (BitConverter.ToUInt16(header, 0) != 0x5A4D)
                {
                    layout.Error = "Invalid DOS MZ signature";
                    return layout;
                }

                int peOff = BitConverter.ToInt32(header, 0x3C);
                if (peOff <= 0 || peOff + 0x108 >= header.Length || BitConverter.ToUInt32(header, peOff) != 0x00004550U)
                {
                    layout.Error = "Invalid PE signature";
                    return layout;
                }

                ushort numSections = BitConverter.ToUInt16(header, peOff + 6);
                ushort optSize = BitConverter.ToUInt16(header, peOff + 20);
                int optOff = peOff + 24;
                if (BitConverter.ToUInt16(header, optOff) != 0x020B)
                {
                    layout.Error = "Not a PE32+ (x86-64) module";
                    return layout;
                }

                uint sizeOfImage = BitConverter.ToUInt32(header, optOff + 56);
                uint excDirRva = BitConverter.ToUInt32(header, optOff + 136);
                uint excDirSize = BitConverter.ToUInt32(header, optOff + 140);
                ulong peImageBase = source.IsVirtualLayout
                    ? source.ImageBase
                    : BitConverter.ToUInt64(header, optOff + 24);

                layout.ImageBase = peImageBase;
                layout.SizeOfImage = sizeOfImage;

                int secTableOff = optOff + optSize;
                if (secTableOff + numSections * 40 > header.Length)
                {
                    layout.Error = "Section table exceeds 4KB PE header";
                    return layout;
                }

                var sections = new PeSectionInfo[numSections];
                for (int i = 0; i < numSections; i++)
                {
                    int o = secTableOff + i * 40;
                    int nameLen = 0;
                    while (nameLen < 8 && header[o + nameLen] != 0) nameLen++;
                    sections[i] = new PeSectionInfo
                    {
                        Name = Encoding.ASCII.GetString(header, o, nameLen),
                        VirtualSize = BitConverter.ToUInt32(header, o + 8),
                        VirtualAddress = BitConverter.ToUInt32(header, o + 12),
                        RawSize = BitConverter.ToUInt32(header, o + 16),
                        RawOffset = BitConverter.ToUInt32(header, o + 20),
                        Characteristics = BitConverter.ToUInt32(header, o + 36)
                    };
                }

                // Identify code section (.xtext or first executable > 1MB), rdata/vtable section (.text or non-exec > 1MB), and small RTTI data sections
                PeSectionInfo? codeSec = null;
                PeSectionInfo? rdataSec = null;
                var smallDataSecs = new List<PeSectionInfo>();

                for (int i = 0; i < sections.Length; i++)
                {
                    var s = sections[i];
                    uint len = source.IsVirtualLayout ? s.VirtualSize : s.RawSize;
                    if (len == 0) continue;
                    bool isExec = (s.Characteristics & 0x20000000U) != 0;
                    if (s.Name == ".xtext" || (codeSec == null && isExec && len > 0x10000))
                    {
                        if (codeSec == null || len > (source.IsVirtualLayout ? codeSec.Value.VirtualSize : codeSec.Value.RawSize))
                            codeSec = s;
                    }
                    if (s.Name == ".text" || s.Name == ".rdata")
                    {
                        if (rdataSec == null || len > (source.IsVirtualLayout ? rdataSec.Value.VirtualSize : rdataSec.Value.RawSize))
                            rdataSec = s;
                    }
                    // Skip giant .tls$ asset blob (> 48MB) when scanning for RTTI TypeDescriptor strings
                    if (len <= 32 * 1024 * 1024 && s.Name != ".rsrc" && s.Name != ".idata" && s.Name != ".xcode")
                        smallDataSecs.Add(s);
                }

                if (!codeSec.HasValue)
                {
                    layout.Error = "No executable code section found in game_plugin.dll";
                    return layout;
                }

                // Read Exception Directory (.pdata / .xcode) for O(log N) function start lookup
                byte[] excBytes = null;
                if (excDirRva != 0 && excDirSize >= 12 && excDirSize <= 16 * 1024 * 1024)
                {
                    long excOff = MapRva(source, sections, excDirRva);
                    if (excOff >= 0)
                    {
                        excBytes = new byte[excDirSize];
                        if (!source.ReadBytes(excOff, excBytes, (int)excDirSize))
                            excBytes = null;
                    }
                }
                if (excBytes == null)
                {
                    layout.Error = "Failed to read PE Exception Directory";
                    return layout;
                }

                // Step 1: Locate MSVC RTTI TypeDescriptors across small data sections (prefer .xdata / .data)
                var wantedRtti = new[]
                {
                    RttiPersonTable,
                    RttiPlayingData,
                    RttiActualPlayer,
                    RttiActualNonPlayer,
                    RttiHumanNonPlayer,
                    RttiPlayerAndNonPlayer,
                    RttiClubTable,
                    RttiCompTable,
                    RttiNationTable,
                    RttiStadiumTable,
                    RttiLanguageTable,
                    RttiInjuryTable,
                    RttiClub,
                    RttiClubFinance,
                    RttiComp,
                    RttiNation,
                    RttiNationalTeamContainer,
                    RttiStadium,
                    RttiLanguage,
                    RttiInjury,
                    RttiContract,
                    RttiFullContract,
                    RttiBasicContract,
                    RttiLoanContract
                };
                var tdRvas = FindTypeDescriptors(source, smallDataSecs, wantedRtti);
                if (!tdRvas.TryGetValue(RttiPersonTable, out uint personTableTdRva)
                    || !tdRvas.TryGetValue(RttiPlayingData, out uint playingDataTdRva)
                    || !tdRvas.TryGetValue(RttiActualPlayer, out uint actualPlayerTdRva)
                    || !tdRvas.TryGetValue(RttiActualNonPlayer, out uint actualNonPlayerTdRva)
                    || !tdRvas.TryGetValue(RttiHumanNonPlayer, out uint humanNonPlayerTdRva)
                    || !tdRvas.TryGetValue(RttiPlayerAndNonPlayer, out uint playerAndNonPlayerTdRva))
                {
                    layout.Error = $"Missing core RTTI TypeDescriptors (found {tdRvas.Count}/{wantedRtti.Length})";
                    return layout;
                }

                layout.ActualPlayerTypeDescRva = actualPlayerTdRva;
                layout.ActualNonPlayerTypeDescRva = actualNonPlayerTdRva;
                layout.HumanNonPlayerTypeDescRva = humanNonPlayerTdRva;
                layout.PlayerAndNonPlayerTypeDescRva = playerAndNonPlayerTdRva;

                tdRvas.TryGetValue(RttiClub, out layout.ClubTypeDescRva);
                tdRvas.TryGetValue(RttiClubFinance, out layout.ClubFinanceTypeDescRva);
                tdRvas.TryGetValue(RttiComp, out layout.CompTypeDescRva);
                tdRvas.TryGetValue(RttiNation, out layout.NationTypeDescRva);
                tdRvas.TryGetValue(RttiNationalTeamContainer, out layout.NationalTeamContainerTypeDescRva);
                tdRvas.TryGetValue(RttiStadium, out layout.StadiumTypeDescRva);
                tdRvas.TryGetValue(RttiLanguage, out layout.LanguageTypeDescRva);
                tdRvas.TryGetValue(RttiInjury, out layout.InjuryTypeDescRva);
                tdRvas.TryGetValue(RttiContract, out layout.ContractTypeDescRva);
                tdRvas.TryGetValue(RttiFullContract, out layout.FullContractTypeDescRva);
                tdRvas.TryGetValue(RttiBasicContract, out layout.BasicContractTypeDescRva);
                tdRvas.TryGetValue(RttiLoanContract, out layout.LoanContractTypeDescRva);

                // Step 2: Locate CompleteObjectLocators (offset==0) & vtable RVAs for DATABASE_TABLE<PERSON> and PLAYING_DATA
                var rdataCandidates = new List<PeSectionInfo>();
                if (rdataSec.HasValue) rdataCandidates.Add(rdataSec.Value);
                for (int i = 0; i < smallDataSecs.Count; i++)
                {
                    if (!rdataSec.HasValue || smallDataSecs[i].VirtualAddress != rdataSec.Value.VirtualAddress)
                        rdataCandidates.Add(smallDataSecs[i]);
                }

                uint personTableColRva = FindPrimaryColRva(source, rdataCandidates, personTableTdRva);
                uint playingDataColRva = FindPrimaryColRva(source, rdataCandidates, playingDataTdRva);
                if (personTableColRva == 0 || playingDataColRva == 0)
                {
                    layout.Error = $"Failed to resolve RTTI COLs (personTable=0x{personTableColRva:X}, playingData=0x{playingDataColRva:X})";
                    return layout;
                }

                uint personTableVtRva = FindVtableRvaByCol(source, rdataCandidates, peImageBase + personTableColRva);
                uint playingDataVtRva = FindVtableRvaByCol(source, rdataCandidates, peImageBase + playingDataColRva);
                if (personTableVtRva == 0 || playingDataVtRva == 0)
                {
                    layout.Error = $"Failed to resolve vtables (personTable=0x{personTableVtRva:X}, playingData=0x{playingDataVtRva:X})";
                    return layout;
                }

                layout.PersonDbTableVtableRva = personTableVtRva;
                layout.PlayingDataVtableRva = playingDataVtRva;

                // Step 3: Find RIP-relative LEA referencing personTableVtRva in executable code section
                if (!FindPersonTableCtorAndOffsets(
                    source,
                    codeSec.Value,
                    personTableVtRva,
                    out uint ctorLeaRva,
                    out int personTableOff,
                    out int vecOff))
                {
                    layout.Error = "Failed to locate DATABASE_TABLE<PERSON> constructor LEA or offsets";
                    return layout;
                }

                layout.PersonTableOffset = personTableOff;
                layout.PersonTableVecOffset = vecOff;

                // Step 4: Walk ExceptionDir + CALL chain: fn1 (DATABASE::init_tables) -> fn2 (DATABASE::ctor) -> static DATABASE lea rcx,[rip+disp]
                if (!TryFindFunctionBounds(excBytes, ctorLeaRva, out uint fn1Start, out uint fn1End))
                {
                    layout.Error = $"ExceptionDir lookup failed for ctorLeaRva 0x{ctorLeaRva:X}";
                    return layout;
                }

                if (!TryFindUniqueCallSite(source, codeSec.Value, fn1Start, out uint callFn1Rva))
                {
                    layout.Error = $"Failed to locate unique CALL to DATABASE table init fn1 0x{fn1Start:X}";
                    return layout;
                }

                if (!TryFindFunctionStart(excBytes, callFn1Rva, out uint fn2Start))
                {
                    layout.Error = $"ExceptionDir lookup failed for callFn1Rva 0x{callFn1Rva:X}";
                    return layout;
                }

                if (!TryFindStaticDatabaseFromCaller(source, codeSec.Value, fn2Start, out uint databaseRva))
                {
                    layout.Error = $"Failed to decode static DATABASE lea rcx before CALL to fn2 0x{fn2Start:X}";
                    return layout;
                }

                layout.DatabaseInstanceRva = databaseRva;

                // Step 5 (v7.0 Extended Multi-Table): Resolve CLUB, COMP, NATION, STADIUM tables inside DATABASE::init_tables (fn1Start..fn1End)
                ResolveExtendedDatabaseTables(
                    source,
                    codeSec.Value,
                    rdataCandidates,
                    peImageBase,
                    fn1Start,
                    fn1End,
                    tdRvas,
                    layout);

                layout.IsValid = true;
                return layout;
            }
            catch (Exception ex)
            {
                layout.Error = "PE resolution exception: " + ex.Message;
                return layout;
            }
            finally
            {
                sw.Stop();
                layout.ResolutionMs = sw.ElapsedMilliseconds;
            }
        }

        private static long MapRva(IRamImageSource source, PeSectionInfo[] sections, uint rva)
        {
            if (source.IsVirtualLayout) return rva;
            for (int i = 0; i < sections.Length; i++)
            {
                var s = sections[i];
                if (rva >= s.VirtualAddress && rva < s.VirtualAddress + s.RawSize)
                    return s.RawOffset + (rva - s.VirtualAddress);
            }
            return -1;
        }

        private static long SectionStart(IRamImageSource source, PeSectionInfo sec)
        {
            return source.IsVirtualLayout ? (long)sec.VirtualAddress : (long)sec.RawOffset;
        }

        private static int SectionLen(IRamImageSource source, PeSectionInfo sec)
        {
            uint len = source.IsVirtualLayout ? sec.VirtualSize : sec.RawSize;
            return (int)Math.Min(int.MaxValue, len);
        }

        private static Dictionary<string, uint> FindTypeDescriptors(
            IRamImageSource source,
            List<PeSectionInfo> secs,
            string[] names)
        {
            var result = new Dictionary<string, uint>(StringComparer.Ordinal);
            var needles = new byte[names.Length][];
            for (int i = 0; i < names.Length; i++)
                needles[i] = Encoding.ASCII.GetBytes(names[i] + "\0");

            // Prioritize .xdata / .data sections first (where MSVC places TypeDescriptors)
            var ordered = new List<PeSectionInfo>(secs);
            ordered.Sort((a, b) =>
            {
                int pa = a.Name == ".xdata" ? 0 : (a.Name == ".data" || a.Name == ".sdata" ? 1 : 2);
                int pb = b.Name == ".xdata" ? 0 : (b.Name == ".data" || b.Name == ".sdata" ? 1 : 2);
                return pa.CompareTo(pb);
            });

            for (int si = 0; si < ordered.Count && result.Count < names.Length; si++)
            {
                var sec = ordered[si];
                int len = SectionLen(source, sec);
                if (len < 0x40) continue;
                byte[] buf = new byte[len];
                if (!source.ReadBytes(SectionStart(source, sec), buf, len)) continue;

                for (int ni = 0; ni < names.Length; ni++)
                {
                    if (result.ContainsKey(names[ni])) continue;
                    int pos = IndexOfBytes(buf, needles[ni], 0, len);
                    if (pos >= 0x10)
                    {
                        // MSVC x64 TypeDescriptor has name at +0x10
                        result[names[ni]] = sec.VirtualAddress + (uint)(pos - 0x10);
                    }
                }
            }
            return result;
        }

        private static uint FindPrimaryColRva(IRamImageSource source, List<PeSectionInfo> secs, uint tdRva)
        {
            for (int si = 0; si < secs.Count; si++)
            {
                var sec = secs[si];
                int len = SectionLen(source, sec);
                if (len < 24) continue;
                byte[] buf = new byte[len];
                if (!source.ReadBytes(SectionStart(source, sec), buf, len)) continue;

                for (int i = 0; i <= len - 24; i += 4)
                {
                    // CompleteObjectLocator (x64):
                    // +0: signature == 1
                    // +4: offset == 0 (primary vtable)
                    // +8: cdOffset == 0
                    // +12: pTypeDescriptor == tdRva
                    // +20: pSelf == colRva
                    if (BitConverter.ToUInt32(buf, i + 12) != tdRva) continue;
                    if (BitConverter.ToUInt32(buf, i) != 1U) continue;
                    if (BitConverter.ToUInt32(buf, i + 4) != 0U) continue;
                    uint colRva = sec.VirtualAddress + (uint)i;
                    if (BitConverter.ToUInt32(buf, i + 20) == colRva)
                        return colRva;
                }
            }
            return 0;
        }

        private static uint FindVtableRvaByCol(IRamImageSource source, List<PeSectionInfo> secs, ulong colVa)
        {
            for (int si = 0; si < secs.Count; si++)
            {
                var sec = secs[si];
                int len = SectionLen(source, sec);
                if (len < 16) continue;
                byte[] buf = new byte[len];
                if (!source.ReadBytes(SectionStart(source, sec), buf, len)) continue;

                for (int i = 0; i <= len - 16; i += 8)
                {
                    if (BitConverter.ToUInt64(buf, i) == colVa)
                    {
                        // Vtable starts immediately after the meta-pointer (col ptr at vt[-1])
                        return sec.VirtualAddress + (uint)(i + 8);
                    }
                }
            }
            return 0;
        }

        private static bool FindPersonTableCtorAndOffsets(
            IRamImageSource source,
            PeSectionInfo codeSec,
            uint personTableVtRva,
            out uint leaRva,
            out int personTableOff,
            out int vecOff)
        {
            leaRva = 0;
            personTableOff = 0;
            vecOff = 0;

            int totalLen = SectionLen(source, codeSec);
            long basePos = SectionStart(source, codeSec);
            const int ChunkSize = 4 * 1024 * 1024;
            const int Overlap = 512;
            byte[] buf = new byte[ChunkSize + Overlap];

            for (int offset = 0; offset < totalLen; offset += ChunkSize)
            {
                int readLen = Math.Min(buf.Length, totalLen - offset);
                if (readLen < 16) break;
                if (!source.ReadBytes(basePos + offset, buf, readLen)) continue;

                int scanLimit = Math.Min(ChunkSize, readLen - 7);
                for (int i = 0; i < scanLimit; i++)
                {
                    // Match `48 8D ?? xx xx xx xx` or `4C 8D ?? xx xx xx xx` where ModRM has mod=00, rm=101 (RIP-relative)
                    byte rex = buf[i];
                    if (rex != 0x48 && rex != 0x4C) continue;
                    if (buf[i + 1] != 0x8D) continue;
                    if ((buf[i + 2] & 0xC7) != 0x05) continue;

                    uint curRva = codeSec.VirtualAddress + (uint)(offset + i);
                    int disp = BitConverter.ToInt32(buf, i + 3);
                    long target = (long)curRva + 7L + disp;
                    if (target != (long)personTableVtRva) continue;

                    // Decode vecOffset (`mov [rdi+disp32], rbx` => 48 89 9F <disp32>) and personTableOffset (`mov [rsi+disp8/32], rdi` => 48 89 7E <disp8> or 48 89 BE <disp32>) within next 0x160 bytes!
                    int foundVec = 0;
                    int foundTbl = 0;
                    int winEnd = Math.Min(readLen - 8, i + 0x160);
                    for (int j = i + 7; j < winEnd; j++)
                    {
                        if (buf[j] == 0x48 && buf[j + 1] == 0x89)
                        {
                            byte modrm = buf[j + 2];
                            // mov [rdi + disp32], rbx (0x9F) or mov [rdi + disp8], rbx (0x5F)
                            if (foundVec == 0 && modrm == 0x9F)
                            {
                                int d = BitConverter.ToInt32(buf, j + 3);
                                if (d >= 0x40 && d <= 0x200) foundVec = d;
                            }
                            else if (foundVec == 0 && modrm == 0x5F)
                            {
                                sbyte d = (sbyte)buf[j + 3];
                                if (d >= 0x40) foundVec = d;
                            }
                            // mov [rsi + disp8], rdi (0x7E) or mov [rsi + disp32], rdi (0xBE)
                            if (modrm == 0x7E)
                            {
                                sbyte d = (sbyte)buf[j + 3];
                                if (d >= 0 && d <= 0x7F) { foundTbl = d; break; }
                            }
                            else if (modrm == 0xBE)
                            {
                                int d = BitConverter.ToInt32(buf, j + 3);
                                if (d >= 0 && d <= 0x2000) { foundTbl = d; break; }
                            }
                        }
                    }

                    if (foundVec > 0 && foundTbl > 0)
                    {
                        leaRva = curRva;
                        personTableOff = foundTbl;
                        vecOff = foundVec;
                        return true;
                    }
                }
            }

            return false;
        }

        public static bool TryFindFunctionStart(byte[] excDirBytes, uint rva, out uint startRva)
        {
            return TryFindFunctionBounds(excDirBytes, rva, out startRva, out _);
        }

        public static bool TryFindFunctionBounds(byte[] excDirBytes, uint rva, out uint startRva, out uint endRva)
        {
            startRva = 0;
            endRva = 0;
            if (excDirBytes == null || excDirBytes.Length < 12) return false;
            int lo = 0;
            int hi = (excDirBytes.Length / 12) - 1;
            while (lo <= hi)
            {
                int mid = (lo + hi) >> 1;
                int o = mid * 12;
                uint begin = BitConverter.ToUInt32(excDirBytes, o);
                uint end = BitConverter.ToUInt32(excDirBytes, o + 4);
                if (rva < begin) hi = mid - 1;
                else if (rva >= end) lo = mid + 1;
                else
                {
                    startRva = begin;
                    endRva = end;
                    return true;
                }
            }
            return false;
        }

        private static void ResolveExtendedDatabaseTables(
            IRamImageSource source,
            PeSectionInfo codeSec,
            List<PeSectionInfo> rdataCandidates,
            ulong peImageBase,
            uint fn1Start,
            uint fn1End,
            Dictionary<string, uint> tdRvas,
            ResolvedGamePluginLayout layout)
        {
            if (fn1End <= fn1Start || fn1Start < codeSec.VirtualAddress) return;
            uint fnLenU = fn1End - fn1Start;
            if (fnLenU < 64 || fnLenU > 256 * 1024) return;
            int fnLen = (int)fnLenU;

            long fnPos = SectionStart(source, codeSec) + (fn1Start - codeSec.VirtualAddress);
            byte[] fnBuf = new byte[fnLen];
            if (!source.ReadBytes(fnPos, fnBuf, fnLen)) return;

            TryResolveSingleTableInInitFn(
                source, rdataCandidates, peImageBase, fnBuf, fn1Start, tdRvas, RttiClubTable,
                out layout.ClubDbTableVtableRva, out layout.ClubTableOffset, out layout.ClubTableVecOffset);

            TryResolveSingleTableInInitFn(
                source, rdataCandidates, peImageBase, fnBuf, fn1Start, tdRvas, RttiCompTable,
                out layout.CompDbTableVtableRva, out layout.CompTableOffset, out layout.CompTableVecOffset);

            TryResolveSingleTableInInitFn(
                source, rdataCandidates, peImageBase, fnBuf, fn1Start, tdRvas, RttiNationTable,
                out layout.NationDbTableVtableRva, out layout.NationTableOffset, out layout.NationTableVecOffset);

            TryResolveSingleTableInInitFn(
                source, rdataCandidates, peImageBase, fnBuf, fn1Start, tdRvas, RttiStadiumTable,
                out layout.StadiumDbTableVtableRva, out layout.StadiumTableOffset, out layout.StadiumTableVecOffset, out _);

            TryResolveSingleTableInInitFn(
                source, rdataCandidates, peImageBase, fnBuf, fn1Start, tdRvas, RttiLanguageTable,
                out layout.LanguageDbTableVtableRva, out layout.LanguageTableOffset, out layout.LanguageTableVecOffset, out layout.LanguageTableIndexVecOffset);

            TryResolveSingleTableInInitFn(
                source, rdataCandidates, peImageBase, fnBuf, fn1Start, tdRvas, RttiInjuryTable,
                out layout.InjuryDbTableVtableRva, out layout.InjuryTableOffset, out layout.InjuryTableVecOffset, out layout.InjuryTableIndexVecOffset);
        }

        private static void TryResolveSingleTableInInitFn(
            IRamImageSource source,
            List<PeSectionInfo> rdataCandidates,
            ulong peImageBase,
            byte[] fnBuf,
            uint fnStartRva,
            Dictionary<string, uint> tdRvas,
            string rttiName,
            out uint vtRva,
            out int tableOff,
            out int vecOff)
        {
            TryResolveSingleTableInInitFn(
                source, rdataCandidates, peImageBase, fnBuf, fnStartRva, tdRvas, rttiName,
                out vtRva, out tableOff, out vecOff, out _);
        }

        private static void TryResolveSingleTableInInitFn(
            IRamImageSource source,
            List<PeSectionInfo> rdataCandidates,
            ulong peImageBase,
            byte[] fnBuf,
            uint fnStartRva,
            Dictionary<string, uint> tdRvas,
            string rttiName,
            out uint vtRva,
            out int tableOff,
            out int vecOff,
            out int indexVecOff)
        {
            vtRva = 0;
            tableOff = -1;
            vecOff = 0;
            indexVecOff = 0;

            if (!tdRvas.TryGetValue(rttiName, out uint tdRva) || tdRva == 0) return;
            uint colRva = FindPrimaryColRva(source, rdataCandidates, tdRva);
            if (colRva == 0) return;
            uint foundVt = FindVtableRvaByCol(source, rdataCandidates, peImageBase + colRva);
            if (foundVt == 0) return;

            int scanLimit = fnBuf.Length - 7;
            for (int i = 0; i < scanLimit; i++)
            {
                byte rex = fnBuf[i];
                if (rex != 0x48 && rex != 0x4C) continue;
                if (fnBuf[i + 1] != 0x8D) continue;
                if ((fnBuf[i + 2] & 0xC7) != 0x05) continue;

                uint curRva = fnStartRva + (uint)i;
                int disp = BitConverter.ToInt32(fnBuf, i + 3);
                if ((long)curRva + 7L + disp != (long)foundVt) continue;

                int foundVec = 0;
                int foundIndexVec = 0;
                int foundTbl = -1;
                int winEnd = Math.Min(fnBuf.Length - 8, i + 0x1A0);
                for (int j = i + 7; j < winEnd; j++)
                {
                    byte b0 = fnBuf[j];
                    if (foundIndexVec == 0 && (b0 == 0x48 || b0 == 0x4C) && fnBuf[j + 1] == 0x8D)
                    {
                        byte modrm = fnBuf[j + 2];
                        // lea reg, [rdi + disp8] (mod=01, rm=111 -> (modrm & 0xC7) == 0x47)
                        if ((modrm & 0xC7) == 0x47)
                        {
                            sbyte d = (sbyte)fnBuf[j + 3];
                            if (d >= 0x40 && d <= 0x7F) foundIndexVec = d;
                        }
                        // lea reg, [rdi + disp32] (mod=10, rm=111 -> (modrm & 0xC7) == 0x87)
                        else if ((modrm & 0xC7) == 0x87)
                        {
                            int d = BitConverter.ToInt32(fnBuf, j + 3);
                            if (d >= 0x40 && d <= 0x200) foundIndexVec = d;
                        }
                    }
                    if ((b0 == 0x48 || b0 == 0x4C) && fnBuf[j + 1] == 0x89)
                    {
                        byte modrm = fnBuf[j + 2];
                        // mov [rdi + disp32], reg  (mod=10, rm=111 -> (modrm & 0xC7) == 0x87)
                        if (foundVec == 0 && (modrm & 0xC7) == 0x87)
                        {
                            int d = BitConverter.ToInt32(fnBuf, j + 3);
                            if (d >= 0x40 && d <= 0x200) foundVec = d;
                        }
                        // mov [rdi + disp8], reg   (mod=01, rm=111 -> (modrm & 0xC7) == 0x47)
                        else if (foundVec == 0 && (modrm & 0xC7) == 0x47)
                        {
                            sbyte d = (sbyte)fnBuf[j + 3];
                            if (d >= 0x40) foundVec = d;
                        }
                        // mov [rsi + disp8/disp32/0], rdi
                        if (b0 == 0x48 && modrm == 0x3E)
                        {
                            foundTbl = 0;
                            break;
                        }
                        if (b0 == 0x48 && modrm == 0x7E)
                        {
                            sbyte d = (sbyte)fnBuf[j + 3];
                            if (d >= 0 && d <= 0x7F) { foundTbl = d; break; }
                        }
                        if (b0 == 0x48 && modrm == 0xBE)
                        {
                            int d = BitConverter.ToInt32(fnBuf, j + 3);
                            if (d >= 0 && d <= 0x2000) { foundTbl = d; break; }
                        }
                    }
                }

                if ((foundVec > 0 || foundIndexVec > 0) && foundTbl >= 0)
                {
                    vtRva = foundVt;
                    tableOff = foundTbl;
                    vecOff = foundVec;
                    indexVecOff = foundIndexVec;
                    return;
                }
            }
        }

        private static bool TryFindUniqueCallSite(
            IRamImageSource source,
            PeSectionInfo codeSec,
            uint targetFnRva,
            out uint callRva)
        {
            callRva = 0;
            int matches = 0;
            int totalLen = SectionLen(source, codeSec);
            long basePos = SectionStart(source, codeSec);
            const int ChunkSize = 4 * 1024 * 1024;
            const int Overlap = 16;
            byte[] buf = new byte[ChunkSize + Overlap];

            for (int offset = 0; offset < totalLen; offset += ChunkSize)
            {
                int readLen = Math.Min(buf.Length, totalLen - offset);
                if (readLen < 5) break;
                if (!source.ReadBytes(basePos + offset, buf, readLen)) continue;

                int scanLimit = Math.Min(ChunkSize, readLen - 5);
                for (int i = 0; i < scanLimit; i++)
                {
                    if (buf[i] != 0xE8) continue;
                    uint curRva = codeSec.VirtualAddress + (uint)(offset + i);
                    int rel = BitConverter.ToInt32(buf, i + 1);
                    if ((long)curRva + 5L + rel == (long)targetFnRva)
                    {
                        callRva = curRva;
                        matches++;
                        if (matches > 1) return false;
                    }
                }
            }
            return matches == 1;
        }

        private static bool TryFindStaticDatabaseFromCaller(
            IRamImageSource source,
            PeSectionInfo codeSec,
            uint targetFnRva,
            out uint databaseRva)
        {
            databaseRva = 0;
            int totalLen = SectionLen(source, codeSec);
            long basePos = SectionStart(source, codeSec);
            const int ChunkSize = 4 * 1024 * 1024;
            const int Overlap = 64;
            byte[] buf = new byte[ChunkSize + Overlap];

            for (int offset = 0; offset < totalLen; offset += ChunkSize)
            {
                int readLen = Math.Min(buf.Length, totalLen - offset);
                if (readLen < 16) break;
                if (!source.ReadBytes(basePos + offset, buf, readLen)) continue;

                int scanLimit = Math.Min(ChunkSize, readLen - 5);
                for (int i = 0; i < scanLimit; i++)
                {
                    if (buf[i] != 0xE8) continue;
                    uint curRva = codeSec.VirtualAddress + (uint)(offset + i);
                    int rel = BitConverter.ToInt32(buf, i + 1);
                    if ((long)curRva + 5L + rel != (long)targetFnRva) continue;

                    // Look back up to 24 bytes for `48 8D 0D <disp32>` (lea rcx, [rip + disp32])
                    int backStart = Math.Max(0, i - 24);
                    for (int j = i - 7; j >= backStart; j--)
                    {
                        if (buf[j] == 0x48 && buf[j + 1] == 0x8D && buf[j + 2] == 0x0D)
                        {
                            uint leaSiteRva = codeSec.VirtualAddress + (uint)(offset + j);
                            int disp = BitConverter.ToInt32(buf, j + 3);
                            long target = (long)leaSiteRva + 7L + disp;
                            if (target > 0 && target < uint.MaxValue)
                            {
                                databaseRva = (uint)target;
                                return true;
                            }
                        }
                    }
                }
            }
            return false;
        }

        private static int IndexOfBytes(byte[] haystack, byte[] needle, int start, int length)
        {
            if (needle == null || needle.Length == 0 || length < needle.Length) return -1;
            byte first = needle[0];
            int max = start + length - needle.Length;
            for (int i = start; i <= max; i++)
            {
                if (haystack[i] != first) continue;
                bool eq = true;
                for (int k = 1; k < needle.Length; k++)
                {
                    if (haystack[i + k] != needle[k]) { eq = false; break; }
                }
                if (eq) return i;
            }
            return -1;
        }
    }

    internal interface ILiveRamAccessor
    {
        bool IsReadable(IntPtr address, int size);
        bool IsWritable(IntPtr address, int size);
        byte ReadByte(IntPtr address);
        short ReadInt16(IntPtr address);
        int ReadInt32(IntPtr address);
        uint ReadUInt32(IntPtr address);
        long ReadInt64(IntPtr address);
        IntPtr ReadPtr(IntPtr address);
        void WriteByte(IntPtr address, byte value);
        void WriteInt16(IntPtr address, short value);
        void WriteInt32(IntPtr address, int value);
    }

    internal sealed class Win32RamAccessor : ILiveRamAccessor
    {
        public static readonly Win32RamAccessor Instance = new Win32RamAccessor();
        internal static readonly bool Supported = OperatingSystem.IsWindows() && IntPtr.Size == 8;

        private const uint MEM_COMMIT = 0x1000;
        private const uint PAGE_NOACCESS = 0x01;
        private const uint PAGE_GUARD = 0x100;
        private const uint PAGE_READONLY = 0x02;
        private const uint PAGE_READWRITE = 0x04;
        private const uint PAGE_WRITECOPY = 0x08;
        private const uint PAGE_EXECUTE_READ = 0x20;
        private const uint PAGE_EXECUTE_READWRITE = 0x40;
        private const uint PAGE_EXECUTE_WRITECOPY = 0x80;

        [StructLayout(LayoutKind.Sequential)]
        private struct MEMORY_BASIC_INFORMATION
        {
            public IntPtr BaseAddress;
            public IntPtr AllocationBase;
            public uint AllocationProtect;
            public ushort PartitionId;
            public ushort Reserved;
            public UIntPtr RegionSize;
            public uint State;
            public uint Protect;
            public uint Type;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern UIntPtr VirtualQuery(IntPtr lpAddress, out MEMORY_BASIC_INFORMATION lpBuffer, UIntPtr dwLength);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        internal static extern IntPtr GetModuleHandleW(string lpModuleName);

        internal static bool TryQueryReadableRegion(IntPtr address, out long regionStart, out long regionEnd)
        {
            regionStart = 0;
            regionEnd = 0;
            if (!Supported) return false;
            long addr = address.ToInt64();
            if (addr < 0x10000L) return false;
            try
            {
                UIntPtr mbiSize = (UIntPtr)Marshal.SizeOf(typeof(MEMORY_BASIC_INFORMATION));
                UIntPtr queried = VirtualQuery(address, out var mbi, mbiSize);
                if (queried == UIntPtr.Zero) return false;
                if (mbi.State != MEM_COMMIT) return false;
                if ((mbi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) != 0) return false;
                uint prot = mbi.Protect & 0xFFU;
                bool readable = prot == PAGE_READONLY || prot == PAGE_READWRITE || prot == PAGE_WRITECOPY
                    || prot == PAGE_EXECUTE_READ || prot == PAGE_EXECUTE_READWRITE || prot == PAGE_EXECUTE_WRITECOPY;
                if (!readable) return false;
                long rStart = mbi.BaseAddress.ToInt64();
                long rEnd = rStart + (long)mbi.RegionSize.ToUInt64();
                if (rEnd <= addr) return false;
                regionStart = rStart;
                regionEnd = rEnd;
                return true;
            }
            catch
            {
                return false;
            }
        }

        public static bool IsReadableRange(IntPtr address, int size)
        {
            long addr = address.ToInt64();
            if (addr < 0x10000L || size <= 0) return false;
            long cur = addr;
            long end = addr + size;
            while (cur < end)
            {
                if (!TryQueryReadableRegion(new IntPtr(cur), out _, out long regionEnd))
                    return false;
                cur = regionEnd;
            }
            return true;
        }

        public static bool IsWritableRange(IntPtr address, int size)
        {
            if (!Supported) return false;
            long addr = address.ToInt64();
            if (addr < 0x10000L || size <= 0) return false;
            try
            {
                UIntPtr mbiSize = (UIntPtr)Marshal.SizeOf(typeof(MEMORY_BASIC_INFORMATION));
                long cur = addr;
                long end = addr + size;
                while (cur < end)
                {
                    UIntPtr queried = VirtualQuery(new IntPtr(cur), out var mbi, mbiSize);
                    if (queried == UIntPtr.Zero) return false;
                    if (mbi.State != MEM_COMMIT) return false;
                    if ((mbi.Protect & (PAGE_GUARD | PAGE_NOACCESS)) != 0) return false;
                    uint prot = mbi.Protect & 0xFFU;
                    bool writable = prot == PAGE_READWRITE || prot == PAGE_WRITECOPY
                        || prot == PAGE_EXECUTE_READWRITE || prot == PAGE_EXECUTE_WRITECOPY;
                    if (!writable) return false;
                    long regionEnd = mbi.BaseAddress.ToInt64() + (long)mbi.RegionSize.ToUInt64();
                    if (regionEnd <= cur) return false;
                    cur = regionEnd;
                }
                return true;
            }
            catch
            {
                return false;
            }
        }

        public bool IsReadable(IntPtr address, int size) => IsReadableRange(address, size);
        public bool IsWritable(IntPtr address, int size) => IsWritableRange(address, size);
        public byte ReadByte(IntPtr address) => Marshal.ReadByte(address);
        public short ReadInt16(IntPtr address) => Marshal.ReadInt16(address);
        public int ReadInt32(IntPtr address) => Marshal.ReadInt32(address);
        public uint ReadUInt32(IntPtr address) => unchecked((uint)Marshal.ReadInt32(address));
        public long ReadInt64(IntPtr address) => Marshal.ReadInt64(address);
        public IntPtr ReadPtr(IntPtr address) => Marshal.ReadIntPtr(address);
        public void WriteByte(IntPtr address, byte value) => Marshal.WriteByte(address, value);
        public void WriteInt16(IntPtr address, short value) => Marshal.WriteInt16(address, value);
        public void WriteInt32(IntPtr address, int value) => Marshal.WriteInt32(address, value);
    }

    // Per-scan ephemeral OS memory-region cache for read-only 119k RAM sweeps.
    // Created fresh inside each synchronous main-thread scan so it never goes stale,
    // collapsing ~240,000 VirtualQuery syscalls (~5,000ms) into ~150 region queries (~15ms).
    internal sealed class RamReadRegionCache : ILiveRamAccessor
    {
        internal delegate bool RegionQueryDelegate(IntPtr address, out long start, out long end);

        private readonly ILiveRamAccessor _inner;
        private readonly bool _useRegionCache;
        private readonly bool _isWin32;
        private readonly RegionQueryDelegate _queryRegion;
        private readonly List<(long start, long end)> _regions = new List<(long start, long end)>(128);
        private long _mru0Start, _mru0End;
        private long _mru1Start, _mru1End;
        internal int SyscallCount { get; private set; }

        public RamReadRegionCache(ILiveRamAccessor inner)
        {
            _inner = inner ?? Win32RamAccessor.Instance;
            _isWin32 = _inner is Win32RamAccessor;
            _useRegionCache = _isWin32;
            _queryRegion = _isWin32 ? (RegionQueryDelegate)Win32RamAccessor.TryQueryReadableRegion : null;
        }

        // Constructor for unit tests to verify MRU + binary-search + boundary merging deterministically
        internal RamReadRegionCache(ILiveRamAccessor inner, RegionQueryDelegate customQuery)
        {
            _inner = inner ?? Win32RamAccessor.Instance;
            _isWin32 = false;
            _useRegionCache = customQuery != null;
            _queryRegion = customQuery;
        }

        private bool TryFindCachedRegion(long addr, out long regStart, out long regEnd)
        {
            int lo = 0;
            int hi = _regions.Count - 1;
            while (lo <= hi)
            {
                int mid = (lo + hi) >> 1;
                var r = _regions[mid];
                if (addr < r.start) hi = mid - 1;
                else if (addr >= r.end) lo = mid + 1;
                else
                {
                    regStart = r.start;
                    regEnd = r.end;
                    return true;
                }
            }
            regStart = 0;
            regEnd = 0;
            return false;
        }

        private void InsertRegion(long rs, long re)
        {
            int lo = 0;
            int hi = _regions.Count;
            while (lo < hi)
            {
                int mid = (lo + hi) >> 1;
                if (_regions[mid].start < rs) lo = mid + 1;
                else hi = mid;
            }

            // Merge with previous adjacent/overlapping region if applicable
            if (lo > 0 && _regions[lo - 1].end >= rs)
            {
                lo--;
                if (_regions[lo].start < rs) rs = _regions[lo].start;
                if (_regions[lo].end > re) re = _regions[lo].end;
                _regions[lo] = (rs, re);
            }
            else
            {
                _regions.Insert(lo, (rs, re));
            }

            // Merge forward with any subsequent adjacent/overlapping regions
            while (lo + 1 < _regions.Count && _regions[lo + 1].start <= re)
            {
                if (_regions[lo + 1].end > re) re = _regions[lo + 1].end;
                _regions[lo] = (rs, re);
                _regions.RemoveAt(lo + 1);
            }

            _mru1Start = _mru0Start;
            _mru1End = _mru0End;
            _mru0Start = rs;
            _mru0End = re;
        }

        public bool IsReadable(IntPtr address, int size)
        {
            if (!_useRegionCache)
                return _inner.IsReadable(address, size);

            long addr = address.ToInt64();
            if (addr < 0x10000L || size <= 0) return false;
            long end = addr + size;
            if (end <= addr) return false;

            if (addr >= _mru0Start && end <= _mru0End)
                return true;
            if (addr >= _mru1Start && end <= _mru1End)
            {
                long ts = _mru0Start, te = _mru0End;
                _mru0Start = _mru1Start;
                _mru0End = _mru1End;
                _mru1Start = ts;
                _mru1End = te;
                return true;
            }

            long cur = addr;
            while (cur < end)
            {
                if (TryFindCachedRegion(cur, out long cs, out long ce))
                {
                    _mru1Start = _mru0Start;
                    _mru1End = _mru0End;
                    _mru0Start = cs;
                    _mru0End = ce;
                    cur = ce;
                    continue;
                }

                SyscallCount++;
                if (!_queryRegion(new IntPtr(cur), out long rs, out long re) || re <= cur)
                    return false;
                InsertRegion(rs, re);
                cur = re;
            }

            return true;
        }

        public bool IsWritable(IntPtr address, int size) => _inner.IsWritable(address, size);
        public byte ReadByte(IntPtr address) => _isWin32 ? Marshal.ReadByte(address) : _inner.ReadByte(address);
        public short ReadInt16(IntPtr address) => _isWin32 ? Marshal.ReadInt16(address) : _inner.ReadInt16(address);
        public int ReadInt32(IntPtr address) => _isWin32 ? Marshal.ReadInt32(address) : _inner.ReadInt32(address);
        public uint ReadUInt32(IntPtr address) => _isWin32 ? unchecked((uint)Marshal.ReadInt32(address)) : _inner.ReadUInt32(address);
        public long ReadInt64(IntPtr address) => _isWin32 ? Marshal.ReadInt64(address) : _inner.ReadInt64(address);
        public IntPtr ReadPtr(IntPtr address) => _isWin32 ? Marshal.ReadIntPtr(address) : _inner.ReadPtr(address);
        public void WriteByte(IntPtr address, byte value) => _inner.WriteByte(address, value);
        public void WriteInt16(IntPtr address, short value) => _inner.WriteInt16(address, value);
        public void WriteInt32(IntPtr address, int value) => _inner.WriteInt32(address, value);
    }

    internal struct ResolvedPersonRam
    {
        public IntPtr PersonPtr;
        public IntPtr FullObjPtr;
        public PersonRamClass RamClass;
        public int SubObjOffset;
        public bool PlayerScaled;
        public bool NonPlayerScaled;
    }

    internal struct RamWriteOutcome
    {
        public bool Written;
        public string WrittenValue;
        public string DisplayValue;
        public string FallbackReason;
        public string SpecKey;
    }

    internal sealed class RamDirectBatchRequestItem
    {
        public string Key = "";
        public string RefKey = "";
        public long Uid;
        public int DbIndex = -1;
        public string SectionGroup = "";
        public string Path = "";
        public string Name = "";
        public string Value = "";
        public string Mode = "set";
        public string ExpectedPrev = "";
    }

    internal sealed class RamDirectBatchItemResult
    {
        public string Key = "";
        public bool Ok;
        public bool Written;
        public bool Skipped;
        public bool FallbackNeeded;
        public string PreviousValue = "";
        public string Value = "";
        public string DisplayValue = "";
        public string Engine = "";
        public string Code = "";
        public string Error = "";
        public long Uid;
        public int DbIndex = -1;
        public string SpecKey = "";
    }

    internal sealed class RamDirectBatchSummary
    {
        public bool Ok;
        public int Applied;
        public int Skipped;
        public int FallbackNeeded;
        public int Total;
        public long ElapsedMs;
        public List<RamDirectBatchItemResult> Results = new List<RamDirectBatchItemResult>();
        public HashSet<long> WrittenUids = new HashSet<long>();
    }

    internal sealed class RamPlayerTacticsSnapshot
    {
        public int Ca;
        public int Pa;
        public int Condition;
        public int Sharpness;
        public int Fatigue;
        public int Morale;
        public int Height;
        public int LeftFoot;
        public int RightFoot;
        public Dictionary<string, int> PositionRatings = new Dictionary<string, int>(15, StringComparer.Ordinal);
        public Dictionary<string, int> Attrs = new Dictionary<string, int>(47, StringComparer.Ordinal);
    }

    internal sealed class RamPlayerDynamicsSnapshot
    {
        public int Ca;
        public int Pa;
        public int Morale;
        public int Determination;
        public int Leadership;
        public int Teamwork;
        public int WorkRate;
        public int Aggression;
        public int Bravery;
        public int Composure;
        public int Decisions;
        public int Adaptability;
        public int Ambition;
        public int Loyalty;
        public int Pressure;
        public int Professionalism;
        public int Sportsmanship;
        public int Temperament;
        public int Controversy;
        public int Consistency;
        public int ImportantMatches;
        public int InjuryProneness;
        public int Dirtiness;
        public int Versatility;
    }

    internal sealed class RamStaffCoachingSnapshot
    {
        public int Ca;
        public int Pa;
        public int WorldReputation;
        public int Attacking;
        public int Defending;
        public int Fitness;
        public int Goalkeeping;
        public int Tactical;
        public int Technical;
        public int Possession;
        public int SetPieces;
        public int Determination;
        public int Discipline;
        public int Motivating;
        public int PeopleManagement;
        public int WorkingWithYoungsters;
    }

    internal sealed class RamOppositionPlayerSnapshot
    {
        public int Ca;
        public int Pa;
        public int Condition;
        public int Sharpness;
        public int Fatigue;
        public int Morale;
        public int Composure;
        public int Bravery;
        public int Concentration;
        public int Anticipation;
        public int Pace;
        public int Acceleration;
        public int Finishing;
        public int ImportantMatches;
        public int Consistency;
        public int Dirtiness;
        public int InjuryProneness;
    }

    internal sealed partial class HybridRamEngine
    {
        public const int FieldQuarantineThreshold = 2;
        public const int CircuitBreakerThreshold = 3;

        private static readonly RamFieldSpec PlayerScaledAttrDecodeSpec = new RamFieldSpec(
            "player_attr", RamFieldTargetBase.ActualPlayerBase, 0, RamFieldEncoding.ByteScaledPlayer, 1, 20);

        private static readonly RamFieldSpec NonPlayerScaledAttrDecodeSpec = new RamFieldSpec(
            "staff_attr", RamFieldTargetBase.ActualNonPlayerBase, 0, RamFieldEncoding.ByteScaledNonPlayer, 1, 20);

        private static readonly string[] TacticsRamPosKeys = new[]
        {
            "GK", "SW", "DL", "DC", "DR", "DM", "ML", "MC", "MR",
            "AML", "AMC", "AMR", "ST", "WBL", "WBR"
        };

        private static readonly (string Key, int AttrIndex)[] TacticsRamAttrSpecs = new[]
        {
            // Technical (14)
            ("finishing", 17),
            ("firstTouch", 37),
            ("passing", 22),
            ("dribbling", 16),
            ("technique", 38),
            ("crossing", 15),
            ("tackling", 24),
            ("marking", 20),
            ("heading", 18),
            ("longShots", 19),
            ("corners", 42),
            ("freeKickTaking", 50),
            ("penaltyTaking", 23),
            ("longThrows", 45),
            // Mental (14)
            ("anticipation", 32),
            ("bravery", 58),
            ("composure", 67),
            ("concentration", 68),
            ("decisions", 33),
            ("determination", 66),
            ("flair", 41),
            ("leadership", 55),
            ("offTheBall", 21),
            ("positioning", 35),
            ("teamwork", 43),
            ("vision", 25),
            ("workRate", 44),
            ("aggression", 60),
            // Physical (8)
            ("acceleration", 49),
            ("agility", 61),
            ("balance", 57),
            ("jumpingReach", 54),
            ("naturalFitness", 65),
            ("pace", 53),
            ("stamina", 52),
            ("strength", 51),
            // Goalkeeping (11)
            ("reflexes", 36),
            ("oneOnOnes", 34),
            ("handling", 26),
            ("aerialReach", 27),
            ("commandOfArea", 28),
            ("communication", 29),
            ("kicking", 30),
            ("throwing", 31),
            ("rushingOut", 47),
            ("eccentricity", 46),
            ("punching", 48)
        };

        private readonly object _initLock = new object();
        private readonly object _uidCacheLock = new object();
        private readonly object _resilienceLock = new object();
        private readonly ILiveRamAccessor _mem;
        private volatile bool _initInFlight;
        private volatile bool _initCompleted;
        private long _lastNotLoadedTickMs;
        private ResolvedGamePluginLayout _layout;
        private IntPtr _moduleBase;

        private Dictionary<long, int> _uidToDbIdxCache;
        private IntPtr _uidCacheBeginPtr;
        private int _uidCacheCount;

        private readonly Dictionary<string, int> _fieldMismatchStreaks = new Dictionary<string, int>(StringComparer.Ordinal);
        private readonly HashSet<string> _quarantinedFields = new HashSet<string>(StringComparer.Ordinal);
        private int _structuralFailureStreak;
        private volatile bool _circuitOpen;
        private string _circuitReason = "";

        private long _writesCount;
        private long _fallbacksCount;
        private string _lastFallbackReason = "";
        private volatile bool _ramWritesDisabled;

        public bool IsReady => !_circuitOpen && _initCompleted && _layout != null && _layout.IsValid && _moduleBase != IntPtr.Zero;
        public bool IsCircuitOpen => _circuitOpen;
        public string CircuitReason => _circuitReason ?? "";
        public bool RamWritesDisabled
        {
            get => _ramWritesDisabled;
            set => _ramWritesDisabled = value;
        }
        public ResolvedGamePluginLayout Layout => _layout;
        public long WritesCount => Interlocked.Read(ref _writesCount);
        public long FallbacksCount => Interlocked.Read(ref _fallbacksCount);
        public string LastFallbackReason => _lastFallbackReason ?? "";
        internal ILiveRamAccessor MemAccessor => _mem;
        internal IntPtr ModuleBase => _moduleBase;

        public HybridRamEngine() : this(Win32RamAccessor.Instance) { }

        internal HybridRamEngine(ILiveRamAccessor mem)
        {
            _mem = mem ?? Win32RamAccessor.Instance;
            if (_mem is Win32RamAccessor && !Win32RamAccessor.Supported)
            {
                _layout = new ResolvedGamePluginLayout { IsValid = false, Error = "ram_requires_windows_x64" };
                _initCompleted = true;
            }
        }

        public bool IsFieldQuarantined(string canonicalKey)
        {
            if (string.IsNullOrEmpty(canonicalKey)) return false;
            lock (_resilienceLock)
            {
                return _quarantinedFields.Contains(canonicalKey);
            }
        }

        public string[] GetQuarantinedFieldsSnapshot()
        {
            lock (_resilienceLock)
            {
                if (_quarantinedFields.Count == 0)
                    return Array.Empty<string>();
                var arr = new string[_quarantinedFields.Count];
                _quarantinedFields.CopyTo(arr);
                Array.Sort(arr, StringComparer.Ordinal);
                return arr;
            }
        }

        public void ResetCircuitAndQuarantine()
        {
            lock (_resilienceLock)
            {
                _circuitOpen = false;
                _circuitReason = "";
                _structuralFailureStreak = 0;
                _fieldMismatchStreaks.Clear();
                _quarantinedFields.Clear();
            }
            InvalidateExtendedCaches();
        }

        private void RecordFieldMismatch(string canonicalKey)
        {
            if (string.IsNullOrEmpty(canonicalKey)) return;
            bool newlyQuarantined = false;
            int streak = 0;
            lock (_resilienceLock)
            {
                _fieldMismatchStreaks.TryGetValue(canonicalKey, out streak);
                streak++;
                _fieldMismatchStreaks[canonicalKey] = streak;
                if (streak >= FieldQuarantineThreshold && _quarantinedFields.Add(canonicalKey))
                {
                    newlyQuarantined = true;
                }
            }
            if (newlyQuarantined)
            {
                Plugin.WriteLog($"[HybridRamEngine] Quarantined field '{canonicalKey}' after {FieldQuarantineThreshold} consecutive mismatches");
            }
        }

        private void ResetFieldMismatchStreak(string canonicalKey)
        {
            if (string.IsNullOrEmpty(canonicalKey)) return;
            lock (_resilienceLock)
            {
                _fieldMismatchStreaks.Remove(canonicalKey);
            }
        }

        private void RecordStructuralFailure(string reason)
        {
            bool trippedNow = false;
            string tripReason = reason ?? "structural_failure";
            lock (_resilienceLock)
            {
                _structuralFailureStreak++;
                if (!_circuitOpen && _structuralFailureStreak >= CircuitBreakerThreshold)
                {
                    _circuitOpen = true;
                    _circuitReason = tripReason;
                    trippedNow = true;
                }
            }
            if (trippedNow)
            {
                Plugin.WriteLog($"[HybridRamEngine] Circuit breaker OPEN: {tripReason}");
            }
        }

        private void ResetStructuralFailureStreak()
        {
            lock (_resilienceLock)
            {
                _structuralFailureStreak = 0;
            }
        }

        // For deterministic unit testing with a synthetic layout & in-memory accessor
        internal void InjectResolvedLayoutForTests(IntPtr moduleBase, ResolvedGamePluginLayout layout)
        {
            _moduleBase = moduleBase;
            _layout = layout;
            _initInFlight = false;
            _initCompleted = true;
            ResetCircuitAndQuarantine();
            lock (_uidCacheLock)
            {
                _uidToDbIdxCache = null;
                _uidCacheBeginPtr = IntPtr.Zero;
                _uidCacheCount = 0;
            }
        }

        public void WarmupInBackground()
        {
            if (_initCompleted || _initInFlight) return;
            long now = Environment.TickCount64;
            long prev = Volatile.Read(ref _lastNotLoadedTickMs);
            if (prev > 0 && now - prev < 1200L) return;

            lock (_initLock)
            {
                if (_initCompleted || _initInFlight) return;
                _initInFlight = true;
            }
            Task.Run(() =>
            {
                try { InitializeSync(); }
                catch (Exception ex)
                {
                    Plugin.WriteLog("HybridRamEngine background warmup warning: " + ex.Message);
                }
                finally
                {
                    _initInFlight = false;
                }
            });
        }

        public void InitializeSync()
        {
            if (_initCompleted) return;
            lock (_initLock)
            {
                if (_initCompleted) return;
                try
                {
                    IntPtr hMod = Win32RamAccessor.GetModuleHandleW("game_plugin.dll");
                    if (hMod == IntPtr.Zero)
                    {
                        // FM27 loads game_plugin.dll lazily AFTER BepInEx OnStart().
                        // Never latch _initCompleted=true here — allow automatic retry once loaded!
                        _layout = new ResolvedGamePluginLayout { IsValid = false, Error = "waiting_for_game_plugin_load" };
                        Volatile.Write(ref _lastNotLoadedTickMs, Environment.TickCount64);
                        return;
                    }

                    // Read PE SizeOfImage safely
                    if (!_mem.IsReadable(hMod, 0x400))
                    {
                        _layout = new ResolvedGamePluginLayout { IsValid = false, Error = "game_plugin.dll header unreadable" };
                        _initCompleted = true;
                        return;
                    }

                    int peOff = _mem.ReadInt32(new IntPtr(hMod.ToInt64() + 0x3C));
                    if (peOff <= 0 || peOff > 0x300)
                    {
                        _layout = new ResolvedGamePluginLayout { IsValid = false, Error = "Invalid PE header offset" };
                        _initCompleted = true;
                        return;
                    }
                    int sizeOfImage = _mem.ReadInt32(new IntPtr(hMod.ToInt64() + peOff + 24 + 56));
                    if (sizeOfImage <= 0x10000)
                    {
                        _layout = new ResolvedGamePluginLayout { IsValid = false, Error = "Invalid SizeOfImage" };
                        _initCompleted = true;
                        return;
                    }

                    var src = new ProcessModuleImageSource(hMod, sizeOfImage);
                    var resolved = GamePluginPeResolver.Resolve(src);
                    _moduleBase = hMod;
                    _layout = resolved;
                    _initCompleted = true;

                    if (resolved.IsValid)
                    {
                        int count = TryGetPeopleCount();
                        Plugin.WriteLog($"[HybridRamEngine] READY in {resolved.ResolutionMs}ms! game_plugin=0x{hMod.ToInt64():X}, DATABASE=+0x{resolved.DatabaseInstanceRva:X}, PersonTbl=+0x{resolved.PersonTableOffset:X}, Vec=+0x{resolved.PersonTableVecOffset:X}, People={count}");
                    }
                    else
                    {
                        Plugin.WriteLog($"[HybridRamEngine] Disabled (safe Native fallback): {resolved.Error}");
                    }
                }
                catch (Exception ex)
                {
                    _layout = new ResolvedGamePluginLayout { IsValid = false, Error = ex.Message };
                    _initCompleted = true;
                    Plugin.WriteLog("[HybridRamEngine] Init exception (safe Native fallback): " + ex.Message);
                }
            }
        }

        public bool TryGetPersonVector(out IntPtr beginPtr, out int count, out string error)
        {
            return TryGetPersonVectorCore(true, out beginPtr, out count, out error);
        }

        private bool TryGetPersonVectorCore(bool resetStreakOnSuccess, out IntPtr beginPtr, out int count, out string error)
        {
            beginPtr = IntPtr.Zero;
            count = 0;
            error = "";
            if (!IsReady)
            {
                error = _circuitOpen
                    ? ("circuit_open:" + CircuitReason)
                    : (_layout?.Error ?? "not_initialized");
                return false;
            }

            long modBase = _moduleBase.ToInt64();
            IntPtr tableSlot = new IntPtr(modBase + _layout.DatabaseInstanceRva + _layout.PersonTableOffset);
            if (!_mem.IsReadable(tableSlot, 8))
            {
                error = "database_table_slot_unreadable";
                RecordStructuralFailure(error);
                return false;
            }

            IntPtr personTablePtr = _mem.ReadPtr(tableSlot);
            if (personTablePtr == IntPtr.Zero || !_mem.IsReadable(personTablePtr, _layout.PersonTableVecOffset + 8))
            {
                error = "person_table_null_or_unreadable";
                RecordStructuralFailure(error);
                return false;
            }

            // Strict RTTI vtable confirmation on live DATABASE_TABLE<PERSON>
            IntPtr actualVt = _mem.ReadPtr(personTablePtr);
            IntPtr expectedVt = new IntPtr(modBase + _layout.PersonDbTableVtableRva);
            if (actualVt != expectedVt)
            {
                error = $"person_table_vtable_mismatch(0x{actualVt.ToInt64():X}!=0x{expectedVt.ToInt64():X})";
                RecordStructuralFailure(error);
                return false;
            }

            IntPtr vecPtr = _mem.ReadPtr(new IntPtr(personTablePtr.ToInt64() + _layout.PersonTableVecOffset));
            if (vecPtr == IntPtr.Zero || !_mem.IsReadable(vecPtr, 16))
            {
                error = "person_vec_unreadable";
                RecordStructuralFailure(error);
                return false;
            }

            IntPtr begin = _mem.ReadPtr(vecPtr);
            IntPtr end = _mem.ReadPtr(new IntPtr(vecPtr.ToInt64() + 8));
            long bytes = end.ToInt64() - begin.ToInt64();
            if (begin == IntPtr.Zero || bytes <= 0 || (bytes & 7L) != 0)
            {
                error = "person_vec_empty_or_invalid";
                return false;
            }

            long cnt = bytes / 8L;
            if (cnt < 1 || cnt > 2_000_000)
            {
                error = $"person_vec_count_out_of_bounds({cnt})";
                return false;
            }

            beginPtr = begin;
            count = (int)cnt;
            if (resetStreakOnSuccess)
                ResetStructuralFailureStreak();
            return true;
        }

        public int TryGetPeopleCount()
        {
            return TryGetPersonVector(out _, out int count, out _) ? count : 0;
        }

        public bool TryReadPersonUidByDbIdx(int dbIdx, out long uid)
        {
            uid = 0;
            if (dbIdx < 0) return false;
            if (!TryGetPersonVectorCore(false, out IntPtr beginPtr, out int count, out _))
                return false;
            if (dbIdx >= count) return false;

            IntPtr slotAddr = new IntPtr(beginPtr.ToInt64() + (long)dbIdx * 8L);
            if (!_mem.IsReadable(slotAddr, 8)) return false;
            IntPtr personPtr = _mem.ReadPtr(slotAddr);
            if (personPtr == IntPtr.Zero || !_mem.IsReadable(personPtr, 0x10)) return false;

            int liveDbIdx = _mem.ReadInt32(new IntPtr(personPtr.ToInt64() + 0x08));
            int liveUid = _mem.ReadInt32(new IntPtr(personPtr.ToInt64() + 0x0C));
            if (liveDbIdx != dbIdx || liveUid <= 0) return false;
            uid = liveUid;
            return true;
        }

        public bool TryResolvePerson(int dbIdx, long expectedUid, out ResolvedPersonRam person, out string error)
        {
            person = default;
            error = "";
            if (dbIdx < 0 || expectedUid <= 0 || expectedUid > int.MaxValue)
            {
                error = "invalid_dbIdx_or_uid";
                return false;
            }

            if (!TryGetPersonVectorCore(false, out IntPtr beginPtr, out int count, out error))
                return false;

            if (dbIdx >= count)
            {
                error = $"dbIdx_out_of_range({dbIdx}>={count})";
                return false;
            }

            IntPtr slotAddr = new IntPtr(beginPtr.ToInt64() + (long)dbIdx * 8L);
            if (!_mem.IsReadable(slotAddr, 8))
            {
                error = "person_slot_unreadable";
                return false;
            }

            // Also make sure personPtr readability check covers +0x78 (8 Personality bytes at +0x70..+0x77)!
            IntPtr personPtr = _mem.ReadPtr(slotAddr);
            if (personPtr == IntPtr.Zero || !_mem.IsReadable(personPtr, 0x80))
            {
                error = "person_ptr_unreadable";
                return false;
            }

            // Gate 1A: Exact dbIdx (+0x08) and uid (+0x0C) verification
            int liveDbIdx = _mem.ReadInt32(new IntPtr(personPtr.ToInt64() + 0x08));
            int liveUid = _mem.ReadInt32(new IntPtr(personPtr.ToInt64() + 0x0C));
            if (liveDbIdx != dbIdx || liveUid != (int)expectedUid)
            {
                error = $"identity_mismatch(live={liveDbIdx}/{liveUid},exp={dbIdx}/{expectedUid})";
                return false;
            }

            // Gate 1B: Read MSVC RTTI CompleteObjectLocator from personPtr vtable[-1]
            IntPtr vtPtr = _mem.ReadPtr(personPtr);
            IntPtr colSlot = new IntPtr(vtPtr.ToInt64() - 8L);
            if (!_mem.IsReadable(colSlot, 8))
            {
                error = "person_vtable_col_unreadable";
                return false;
            }

            IntPtr colPtr = _mem.ReadPtr(colSlot);
            if (colPtr == IntPtr.Zero || !_mem.IsReadable(colPtr, 24))
            {
                error = "col_unreadable";
                return false;
            }

            uint colSig = _mem.ReadUInt32(colPtr);
            int subObjOffset = _mem.ReadInt32(new IntPtr(colPtr.ToInt64() + 4));
            uint typeDescRva = _mem.ReadUInt32(new IntPtr(colPtr.ToInt64() + 12));
            if (colSig != 1U || subObjOffset < 0 || subObjOffset > 0x2000)
            {
                error = $"invalid_col(sig={colSig},off=0x{subObjOffset:X})";
                return false;
            }

            PersonRamClass ramClass = PersonRamClass.Unknown;
            if (typeDescRva == _layout.ActualPlayerTypeDescRva) ramClass = PersonRamClass.ActualPlayer;
            else if (typeDescRva == _layout.PlayerAndNonPlayerTypeDescRva) ramClass = PersonRamClass.PlayerAndNonPlayer;
            else if (typeDescRva == _layout.ActualNonPlayerTypeDescRva) ramClass = PersonRamClass.ActualNonPlayer;
            else if (typeDescRva == _layout.HumanNonPlayerTypeDescRva) ramClass = PersonRamClass.HumanNonPlayer;

            if (ramClass == PersonRamClass.Unknown)
            {
                error = $"unsupported_person_rtti(0x{typeDescRva:X})";
                return false;
            }

            IntPtr fullObj = new IntPtr(personPtr.ToInt64() - subObjOffset);
            int requiredBytes = (ramClass == PersonRamClass.ActualPlayer || ramClass == PersonRamClass.PlayerAndNonPlayer)
                ? 0x280
                : 0x100;
            if (!_mem.IsReadable(fullObj, requiredBytes))
            {
                error = "full_obj_unreadable";
                return false;
            }

            bool playerScaled = false;
            bool nonPlayerScaled = false;

            if (ramClass == PersonRamClass.ActualPlayer || ramClass == PersonRamClass.PlayerAndNonPlayer)
            {
                // Gate 1C: Verify embedded db::PLAYING_DATA vtable at fullObj + 0x148!
                IntPtr livePdVt = _mem.ReadPtr(new IntPtr(fullObj.ToInt64() + RamFieldRegistry.ActualPlayerPlayingDataVtableOffset));
                IntPtr expectedPdVt = new IntPtr(_moduleBase.ToInt64() + _layout.PlayingDataVtableRva);
                if (livePdVt != expectedPdVt)
                {
                    error = $"playing_data_vtable_mismatch(0x{livePdVt.ToInt64():X}!=0x{expectedPdVt.ToInt64():X})";
                    RecordStructuralFailure(error);
                    return false;
                }
                sbyte flag = unchecked((sbyte)_mem.ReadByte(new IntPtr(fullObj.ToInt64() + RamFieldRegistry.ActualPlayerScaleFlagOffset)));
                playerScaled = flag < 0;
            }
            else
            {
                byte flag = _mem.ReadByte(new IntPtr(fullObj.ToInt64() + RamFieldRegistry.NonPlayerScaleFlagOffset));
                nonPlayerScaled = (flag & 1) != 0;
            }

            person = new ResolvedPersonRam
            {
                PersonPtr = personPtr,
                FullObjPtr = fullObj,
                RamClass = ramClass,
                SubObjOffset = subObjOffset,
                PlayerScaled = playerScaled,
                NonPlayerScaled = nonPlayerScaled
            };
            ResetStructuralFailureStreak();
            return true;
        }

        private int ReadScaledPlayerAttr(IntPtr fullObjPtr, int attrIndex, bool playerScaled)
        {
            byte raw = _mem.ReadByte(new IntPtr(fullObjPtr.ToInt64() + RamFieldRegistry.ActualPlayerAttrBaseOffset + attrIndex));
            return RamFieldCodec.DecodeFieldValue(PlayerScaledAttrDecodeSpec, raw, playerScaled);
        }

        public bool TryReadPlayerTacticsRam(int dbIdx, long uid, out RamPlayerTacticsSnapshot snapshot)
        {
            snapshot = null;
            if (!IsReady || uid <= 0 || uid > int.MaxValue)
                return false;

            if (dbIdx < 0)
            {
                if (!TryFindPersonDbIdxByUid(uid, out dbIdx))
                    return false;
            }

            if (!TryResolvePerson(dbIdx, uid, out var person, out _))
                return false;

            if (person.RamClass != PersonRamClass.ActualPlayer && person.RamClass != PersonRamClass.PlayerAndNonPlayer)
                return false;

            long fullAddr = person.FullObjPtr.ToInt64();
            var snap = new RamPlayerTacticsSnapshot
            {
                Height = _mem.ReadInt16(new IntPtr(fullAddr + 0x22E)),
                Sharpness = _mem.ReadInt16(new IntPtr(fullAddr + 0x258)),
                Fatigue = _mem.ReadInt16(new IntPtr(fullAddr + 0x25A)),
                Condition = _mem.ReadInt16(new IntPtr(fullAddr + 0x25C)),
                Ca = _mem.ReadInt16(new IntPtr(fullAddr + 0x264)),
                Pa = _mem.ReadInt16(new IntPtr(fullAddr + 0x266)),
                Morale = _mem.ReadByte(new IntPtr(fullAddr + 0x26C)),
                LeftFoot = ReadScaledPlayerAttr(person.FullObjPtr, 39, person.PlayerScaled),
                RightFoot = ReadScaledPlayerAttr(person.FullObjPtr, 40, person.PlayerScaled)
            };

            long posBase = fullAddr + RamFieldRegistry.ActualPlayerAttrBaseOffset;
            for (int p = 0; p < TacticsRamPosKeys.Length; p++)
            {
                int posVal = _mem.ReadByte(new IntPtr(posBase + p));
                if (posVal > 20) posVal = 20;
                snap.PositionRatings[TacticsRamPosKeys[p]] = posVal;
            }

            for (int i = 0; i < TacticsRamAttrSpecs.Length; i++)
            {
                var entry = TacticsRamAttrSpecs[i];
                snap.Attrs[entry.Key] = ReadScaledPlayerAttr(person.FullObjPtr, entry.AttrIndex, person.PlayerScaled);
            }

            snapshot = snap;
            return true;
        }

        public bool TryReadPlayerDynamicsRam(int dbIdx, long uid, out RamPlayerDynamicsSnapshot snapshot)
        {
            snapshot = null;
            if (!IsReady || uid <= 0 || uid > int.MaxValue)
                return false;

            if (dbIdx < 0)
            {
                if (!TryFindPersonDbIdxByUid(uid, out dbIdx))
                    return false;
            }

            if (!TryResolvePerson(dbIdx, uid, out var person, out _))
                return false;

            if (person.RamClass != PersonRamClass.ActualPlayer && person.RamClass != PersonRamClass.PlayerAndNonPlayer)
                return false;

            long fullAddr = person.FullObjPtr.ToInt64();
            long personAddr = person.PersonPtr.ToInt64();
            bool scaled = person.PlayerScaled;

            snapshot = new RamPlayerDynamicsSnapshot
            {
                Ca = _mem.ReadInt16(new IntPtr(fullAddr + 0x264)),
                Pa = _mem.ReadInt16(new IntPtr(fullAddr + 0x266)),
                Morale = _mem.ReadByte(new IntPtr(fullAddr + 0x26C)),
                Determination = ReadScaledPlayerAttr(person.FullObjPtr, 66, scaled),
                Leadership = ReadScaledPlayerAttr(person.FullObjPtr, 55, scaled),
                Teamwork = ReadScaledPlayerAttr(person.FullObjPtr, 43, scaled),
                WorkRate = ReadScaledPlayerAttr(person.FullObjPtr, 44, scaled),
                Aggression = ReadScaledPlayerAttr(person.FullObjPtr, 60, scaled),
                Bravery = ReadScaledPlayerAttr(person.FullObjPtr, 58, scaled),
                Composure = ReadScaledPlayerAttr(person.FullObjPtr, 67, scaled),
                Decisions = ReadScaledPlayerAttr(person.FullObjPtr, 33, scaled),
                Adaptability = _mem.ReadByte(new IntPtr(personAddr + 0x70)),
                Ambition = _mem.ReadByte(new IntPtr(personAddr + 0x71)),
                Loyalty = _mem.ReadByte(new IntPtr(personAddr + 0x72)),
                Pressure = _mem.ReadByte(new IntPtr(personAddr + 0x73)),
                Professionalism = _mem.ReadByte(new IntPtr(personAddr + 0x74)),
                Sportsmanship = _mem.ReadByte(new IntPtr(personAddr + 0x75)),
                Temperament = _mem.ReadByte(new IntPtr(personAddr + 0x76)),
                Controversy = _mem.ReadByte(new IntPtr(personAddr + 0x77)),
                Consistency = ReadScaledPlayerAttr(person.FullObjPtr, 59, scaled),
                ImportantMatches = ReadScaledPlayerAttr(person.FullObjPtr, 62, scaled),
                InjuryProneness = ReadScaledPlayerAttr(person.FullObjPtr, 63, scaled),
                Dirtiness = ReadScaledPlayerAttr(person.FullObjPtr, 56, scaled),
                Versatility = ReadScaledPlayerAttr(person.FullObjPtr, 64, scaled)
            };
            return true;
        }

        private int ReadScaledStaffAttr(IntPtr fullObjPtr, int offset, bool nonPlayerScaled)
        {
            byte raw = _mem.ReadByte(new IntPtr(fullObjPtr.ToInt64() + offset));
            if (raw == 0) return 0;
            int decoded = RamFieldCodec.DecodeFieldValue(NonPlayerScaledAttrDecodeSpec, raw, nonPlayerScaled);
            return RamFieldCodec.Clamp(decoded, 0, 20);
        }

        private int ReadDirectStaffAttr(IntPtr fullObjPtr, int offset)
        {
            byte raw = _mem.ReadByte(new IntPtr(fullObjPtr.ToInt64() + offset));
            return RamFieldCodec.Clamp(raw, 0, 20);
        }

        public bool TryReadStaffCoachingRam(int dbIdx, long uid, out RamStaffCoachingSnapshot snapshot)
        {
            snapshot = null;
            if (!IsReady || uid <= 0 || uid > int.MaxValue)
                return false;

            if (dbIdx < 0)
            {
                if (!TryFindPersonDbIdxByUid(uid, out dbIdx))
                    return false;
            }

            if (!TryResolvePerson(dbIdx, uid, out var person, out _))
                return false;

            if (person.RamClass != PersonRamClass.ActualNonPlayer && person.RamClass != PersonRamClass.HumanNonPlayer)
                return false;

            if (!_mem.IsReadable(person.FullObjPtr, 0xF0))
                return false;

            long fullAddr = person.FullObjPtr.ToInt64();
            bool scaled = person.NonPlayerScaled;

            int rawCa = _mem.ReadInt16(new IntPtr(fullAddr + 0xDA));
            int rawPa = _mem.ReadInt16(new IntPtr(fullAddr + 0xDC));
            int rawRep = _mem.ReadInt16(new IntPtr(fullAddr + 0xD8));

            snapshot = new RamStaffCoachingSnapshot
            {
                Ca = RamFieldCodec.Clamp(rawCa, 0, 200),
                Pa = RamFieldCodec.Clamp(rawPa, 0, 200),
                WorldReputation = RamFieldCodec.Clamp(rawRep, 0, 10000),
                Attacking = ReadScaledStaffAttr(person.FullObjPtr, 0x32, scaled),
                Defending = ReadScaledStaffAttr(person.FullObjPtr, 0x33, scaled),
                Fitness = ReadScaledStaffAttr(person.FullObjPtr, 0x34, scaled),
                Goalkeeping = ReadScaledStaffAttr(person.FullObjPtr, 0x2B, scaled),
                Tactical = ReadScaledStaffAttr(person.FullObjPtr, 0x37, scaled),
                Technical = ReadScaledStaffAttr(person.FullObjPtr, 0x36, scaled),
                Possession = ReadScaledStaffAttr(person.FullObjPtr, 0x35, scaled),
                SetPieces = ReadScaledStaffAttr(person.FullObjPtr, 0x43, scaled),
                Determination = ReadScaledStaffAttr(person.FullObjPtr, 0x1D, scaled),
                Discipline = ReadDirectStaffAttr(person.FullObjPtr, 0x14),
                Motivating = ReadScaledStaffAttr(person.FullObjPtr, 0x2F, scaled),
                PeopleManagement = ReadScaledStaffAttr(person.FullObjPtr, 0x2E, scaled),
                WorkingWithYoungsters = ReadDirectStaffAttr(person.FullObjPtr, 0x1C)
            };
            return true;
        }

        public bool TryReadOppositionPlayerRam(int dbIdx, long uid, out RamOppositionPlayerSnapshot snapshot)
        {
            snapshot = null;
            if (!IsReady || uid <= 0 || uid > int.MaxValue)
                return false;

            if (dbIdx < 0)
            {
                if (!TryFindPersonDbIdxByUid(uid, out dbIdx))
                    return false;
            }

            if (!TryResolvePerson(dbIdx, uid, out var person, out _))
                return false;

            if (person.RamClass != PersonRamClass.ActualPlayer && person.RamClass != PersonRamClass.PlayerAndNonPlayer)
                return false;

            if (!_mem.IsReadable(person.FullObjPtr, 0x280))
                return false;

            long fullAddr = person.FullObjPtr.ToInt64();
            bool scaled = person.PlayerScaled;

            snapshot = new RamOppositionPlayerSnapshot
            {
                Sharpness = _mem.ReadInt16(new IntPtr(fullAddr + 0x258)),
                Fatigue = _mem.ReadInt16(new IntPtr(fullAddr + 0x25A)),
                Condition = _mem.ReadInt16(new IntPtr(fullAddr + 0x25C)),
                Ca = _mem.ReadInt16(new IntPtr(fullAddr + 0x264)),
                Pa = _mem.ReadInt16(new IntPtr(fullAddr + 0x266)),
                Morale = _mem.ReadByte(new IntPtr(fullAddr + 0x26C)),
                Composure = ReadScaledPlayerAttr(person.FullObjPtr, 67, scaled),
                Bravery = ReadScaledPlayerAttr(person.FullObjPtr, 58, scaled),
                Concentration = ReadScaledPlayerAttr(person.FullObjPtr, 68, scaled),
                Anticipation = ReadScaledPlayerAttr(person.FullObjPtr, 32, scaled),
                Pace = ReadScaledPlayerAttr(person.FullObjPtr, 53, scaled),
                Acceleration = ReadScaledPlayerAttr(person.FullObjPtr, 49, scaled),
                Finishing = ReadScaledPlayerAttr(person.FullObjPtr, 17, scaled),
                ImportantMatches = ReadScaledPlayerAttr(person.FullObjPtr, 62, scaled),
                Consistency = ReadScaledPlayerAttr(person.FullObjPtr, 59, scaled),
                Dirtiness = ReadScaledPlayerAttr(person.FullObjPtr, 56, scaled),
                InjuryProneness = ReadScaledPlayerAttr(person.FullObjPtr, 63, scaled)
            };
            return true;
        }

        private IntPtr ComputeFieldAddress(in ResolvedPersonRam person, RamFieldSpec spec)
        {
            switch (spec.TargetBase)
            {
                case RamFieldTargetBase.PersonBase:
                    return new IntPtr(person.PersonPtr.ToInt64() + spec.Offset);
                case RamFieldTargetBase.ActualPlayerBase:
                case RamFieldTargetBase.ActualNonPlayerBase:
                default:
                    return new IntPtr(person.FullObjPtr.ToInt64() + spec.Offset);
            }
        }

        private bool IsScaledFor(in ResolvedPersonRam person, RamFieldSpec spec)
        {
            if (spec.Encoding == RamFieldEncoding.ByteScaledPlayer) return person.PlayerScaled;
            if (spec.Encoding == RamFieldEncoding.ByteScaledNonPlayer) return person.NonPlayerScaled;
            return false;
        }

        public bool TryReadDecodedValue(in ResolvedPersonRam person, RamFieldSpec spec, out int decodedValue)
        {
            return TryReadRawAndDecodedValue(person, spec, out _, out decodedValue);
        }

        public bool TryReadRawAndDecodedValue(in ResolvedPersonRam person, RamFieldSpec spec, out int rawValue, out int decodedValue)
        {
            rawValue = 0;
            decodedValue = 0;
            IntPtr addr = ComputeFieldAddress(person, spec);
            int width = spec.Encoding == RamFieldEncoding.Int16Direct ? 2 : 1;
            if (!_mem.IsReadable(addr, width)) return false;

            rawValue = width == 2 ? (int)_mem.ReadInt16(addr) : (int)_mem.ReadByte(addr);
            decodedValue = RamFieldCodec.DecodeFieldValue(spec, rawValue, IsScaledFor(person, spec));
            return true;
        }

        // Gate 2: Multi-field live fingerprint cross-check against untouched fields in the EntitySession
        private bool VerifySessionFingerprint(
            in ResolvedPersonRam person,
            EntitySession session,
            FieldRecord targetRec,
            out string failReason)
        {
            failReason = "";
            var snapshot = session?.SnapshotFields;
            if (snapshot == null || snapshot.Count == 0)
            {
                failReason = "no_session_snapshot";
                return false;
            }

            int matched = 0;
            int highEntropyMatched = 0;
            int checkedCount = 0;

            // Pass 1: High-entropy fields first (CA, PA, Reputations, Condition, Sharpness, Fatigue, Height)
            for (int pass = 0; pass < 2 && checkedCount < 6; pass++)
            {
                bool wantHighEntropy = pass == 0;
                for (int i = 0; i < snapshot.Count && checkedCount < 6; i++)
                {
                    var f = snapshot[i];
                    if (f == null || ReferenceEquals(f, targetRec) || f.IsTableCell || f.Kind != "number")
                        continue;
                    if (!RamFieldCodec.TryParseStrictInt(f.Value, out int expectedVal))
                        continue;
                    var spec = RamFieldRegistry.Resolve(f.SectionGroup, f.PathLabel, f.Name, person.RamClass);
                    if (spec == null || spec.IsHighEntropyFingerprint != wantHighEntropy)
                        continue;

                    // Skip Human Manager locked-zero staff fields from fingerprint check (their RAM may differ from IGE's 0)
                    if (f.IsReadOnly && expectedVal == 0) continue;
                    if (person.RamClass == PersonRamClass.HumanNonPlayer && RamFieldRegistry.IsHumanManagerLockedZeroSpec(spec))
                        continue;

                    checkedCount++;
                    if (!TryReadDecodedValue(person, spec, out int liveVal))
                    {
                        failReason = $"fingerprint_unreadable({spec.CanonicalKey})";
                        return false;
                    }
                    if (liveVal != expectedVal)
                    {
                        failReason = $"fingerprint_mismatch({spec.CanonicalKey}:ram={liveVal},ige={expectedVal})";
                        return false;
                    }
                    matched++;
                    if (wantHighEntropy) highEntropyMatched++;
                }
            }

            // Require at least 2 independent verified fields (or 1 high-entropy field on minimal partial loads)
            if (matched >= 2 || (matched == 1 && highEntropyMatched >= 1))
                return true;

            failReason = $"insufficient_fingerprint_fields(matched={matched})";
            return false;
        }

        public bool TryWriteField(FieldRecord rec, string requestedRawValue, out RamWriteOutcome outcome)
        {
            outcome = default;

            if (_ramWritesDisabled)
            {
                outcome.FallbackReason = "ram_writes_disabled";
                return false;
            }

            // Gate 0: Eligibility (strictly flat editable numeric Person fields)
            if (rec == null || rec.IsReadOnly || rec.IsTableCell || !string.Equals(rec.Kind, "number", StringComparison.Ordinal))
            {
                outcome.FallbackReason = "ineligible_field_kind_or_readonly";
                return false;
            }

            var session = rec.OwnerSession;
            if (session == null || session.IsDisposed)
            {
                outcome.FallbackReason = "disposed_session";
                return false;
            }

            if (session.Category != EntityCategory.Person)
            {
                return TryWriteExtendedEntitySessionField(rec, requestedRawValue, out outcome);
            }

            if (session.DbIndex < 0 || session.Uid <= 0)
            {
                outcome.FallbackReason = "missing_db_index_or_uid";
                return false;
            }

            if (!IsReady)
            {
                if (_circuitOpen)
                {
                    outcome.FallbackReason = "circuit_open:" + CircuitReason;
                    return false;
                }
                // Lazy-init/retry if game_plugin.dll loaded after Bridge OnStart()
                if (!_initCompleted) WarmupInBackground();
                outcome.FallbackReason = "ram_engine_not_ready";
                return false;
            }

            if (!RamFieldCodec.TryParseStrictInt(requestedRawValue, out int targetVal))
            {
                outcome.FallbackReason = "non_integer_requested_value";
                return false;
            }

            if (!RamFieldCodec.TryParseStrictInt(rec.Value, out int expectedPreVal))
            {
                outcome.FallbackReason = "non_integer_pre_value";
                return false;
            }

            // Gate 1: Resolve exact C++ Person object + RTTI class + PLAYING_DATA vtable check
            if (!TryResolvePerson(session.DbIndex, session.Uid, out var person, out string resolveErr))
            {
                RecordFallback(resolveErr);
                outcome.FallbackReason = resolveErr;
                return false;
            }

            // Resolve exact RAM field descriptor
            var spec = RamFieldRegistry.Resolve(rec.SectionGroup, rec.PathLabel, rec.Name, person.RamClass);
            if (spec == null)
            {
                outcome.FallbackReason = "unmapped_field";
                return false;
            }
            outcome.SpecKey = spec.CanonicalKey;

            // Hard guard: FM27 locks 4 specialist staff attributes to 0 on Human Manager
            // (NEVER touch RAM and NEVER increment global field quarantine mismatch streaks!)
            if (person.RamClass == PersonRamClass.HumanNonPlayer && RamFieldRegistry.IsHumanManagerLockedZeroSpec(spec))
            {
                outcome.FallbackReason = "human_manager_locked_zero";
                return false;
            }

            // Per-field quarantine guard (0 bytes touched)
            if (IsFieldQuarantined(spec.CanonicalKey))
            {
                string qReason = "field_quarantined:" + spec.CanonicalKey;
                RecordFallback(qReason);
                outcome.FallbackReason = qReason;
                return false;
            }

            // Gate 2: Multi-field live fingerprint check (0 mismatches allowed!)
            if (!VerifySessionFingerprint(person, session, rec, out string fpErr))
            {
                RecordFallback(fpErr);
                outcome.FallbackReason = fpErr;
                return false;
            }

            // Gate 3: Target field's own live RAM raw byte/int16 MUST be domain-sane AND decoded value MUST match Native Bridge's pre-edit Value!
            bool isScaled = IsScaledFor(person, spec);
            if (!TryReadRawAndDecodedValue(person, spec, out int liveRawVal, out int livePreVal))
            {
                RecordFallback("target_unreadable");
                outcome.FallbackReason = "target_unreadable";
                return false;
            }
            if (!RamFieldCodec.IsLiveRawValueSaneForWrite(spec, liveRawVal, isScaled))
            {
                RecordFieldMismatch(spec.CanonicalKey);
                string saneErr = $"live_pre_value_out_of_sanity_domain({spec.CanonicalKey}:raw={liveRawVal})";
                RecordFallback(saneErr);
                outcome.FallbackReason = saneErr;
                return false;
            }
            if (livePreVal != expectedPreVal)
            {
                RecordFieldMismatch(spec.CanonicalKey);
                string reason = $"pre_value_mismatch({spec.CanonicalKey}:ram={livePreVal},ige={expectedPreVal})";
                RecordFallback(reason);
                outcome.FallbackReason = reason;
                return false;
            }

            // Gate 4: Compute clamped encoded value, verify page writability, write & readback verify!
            int encoded = RamFieldCodec.EncodeFieldValue(spec, targetVal, isScaled, out int clampedDisplayVal);
            IntPtr targetAddr = ComputeFieldAddress(person, spec);
            int width = spec.Encoding == RamFieldEncoding.Int16Direct ? 2 : 1;

            if (!_mem.IsWritable(targetAddr, width))
            {
                RecordFallback("target_page_not_writable");
                outcome.FallbackReason = "target_page_not_writable";
                return false;
            }

            if (width == 2)
                _mem.WriteInt16(targetAddr, (short)encoded);
            else
                _mem.WriteByte(targetAddr, (byte)(encoded & 0xFF));

            // Immediate readback verification
            if (!TryReadDecodedValue(person, spec, out int livePostVal) || livePostVal != clampedDisplayVal)
            {
                RecordFieldMismatch(spec.CanonicalKey);
                string reason = $"post_readback_mismatch({spec.CanonicalKey}:got={livePostVal},exp={clampedDisplayVal})";
                RecordFallback(reason);
                outcome.FallbackReason = reason;
                return false;
            }

            ResetFieldMismatchStreak(spec.CanonicalKey);
            string finalStr = livePostVal.ToString(CultureInfo.InvariantCulture);
            rec.Value = finalStr;
            rec.DisplayValue = finalStr;
            Interlocked.Increment(ref _writesCount);

            outcome.Written = true;
            outcome.WrittenValue = finalStr;
            outcome.DisplayValue = finalStr;
            return true;
        }

        private void RecordFallback(string reason)
        {
            Interlocked.Increment(ref _fallbacksCount);
            _lastFallbackReason = reason ?? "";
            Plugin.WriteLog($"[HybridRamEngine] Safe fallback -> Native Bridge: {reason}");
        }

        public static bool TryParseRefKeyPerson(string refKey, out long uid, out int dbIdx)
        {
            uid = 0;
            dbIdx = -1;
            if (string.IsNullOrWhiteSpace(refKey)) return false;

            string s = refKey.Trim();
            if (s.Length <= 2 || !s.StartsWith("p_", StringComparison.OrdinalIgnoreCase))
                return false;

            string rest = s.Substring(2);
            int dbMarker = rest.IndexOf("_db_", StringComparison.OrdinalIgnoreCase);
            if (dbMarker >= 0)
            {
                string uidPart = rest.Substring(0, dbMarker);
                string dbPart = rest.Substring(dbMarker + 4);
                if (!long.TryParse(uidPart, NumberStyles.None, CultureInfo.InvariantCulture, out long parsedUid) || parsedUid <= 0)
                    return false;
                if (!int.TryParse(dbPart, NumberStyles.None, CultureInfo.InvariantCulture, out int parsedDbIdx) || parsedDbIdx < 0)
                    return false;
                uid = parsedUid;
                dbIdx = parsedDbIdx;
                return true;
            }

            if (!long.TryParse(rest, NumberStyles.None, CultureInfo.InvariantCulture, out long simpleUid) || simpleUid <= 0)
                return false;

            uid = simpleUid;
            dbIdx = -1;
            return true;
        }

        private Dictionary<long, int> BuildUidToDbIdxCacheLocked(IntPtr beginPtr, int count)
        {
            var map = new Dictionary<long, int>(count);
            var mem = new RamReadRegionCache(_mem);
            long beginAddr = beginPtr.ToInt64();
            bool wholeVecReadable = count > 0 && count <= 2_000_000 && mem.IsReadable(beginPtr, count * 8);

            for (int i = 0; i < count; i++)
            {
                IntPtr slotAddr = new IntPtr(beginAddr + (long)i * 8L);
                if (!wholeVecReadable && !mem.IsReadable(slotAddr, 8))
                    continue;

                IntPtr p = mem.ReadPtr(slotAddr);
                if (p == IntPtr.Zero || !mem.IsReadable(p, 0x10))
                    continue;

                int liveDbIdx = mem.ReadInt32(new IntPtr(p.ToInt64() + 0x08));
                if (liveDbIdx != i) continue;

                int liveUid = mem.ReadInt32(new IntPtr(p.ToInt64() + 0x0C));
                if (liveUid > 0)
                    map[liveUid] = i;
            }

            _uidToDbIdxCache = map;
            _uidCacheBeginPtr = beginPtr;
            _uidCacheCount = count;
            return map;
        }

        private bool VerifyCachedSlot(IntPtr beginPtr, int count, int candidateDbIdx, long expectedUid)
        {
            if (candidateDbIdx < 0 || candidateDbIdx >= count) return false;
            IntPtr slotAddr = new IntPtr(beginPtr.ToInt64() + (long)candidateDbIdx * 8L);
            if (!_mem.IsReadable(slotAddr, 8)) return false;
            IntPtr p = _mem.ReadPtr(slotAddr);
            if (p == IntPtr.Zero || !_mem.IsReadable(p, 0x10)) return false;
            int liveDbIdx = _mem.ReadInt32(new IntPtr(p.ToInt64() + 0x08));
            int liveUid = _mem.ReadInt32(new IntPtr(p.ToInt64() + 0x0C));
            return liveDbIdx == candidateDbIdx && liveUid == (int)expectedUid;
        }

        public bool TryFindPersonDbIdxByUid(long uid, out int dbIdx)
        {
            dbIdx = -1;
            if (uid <= 0 || uid > int.MaxValue) return false;
            if (!TryGetPersonVectorCore(false, out IntPtr beginPtr, out int count, out _))
                return false;

            lock (_uidCacheLock)
            {
                bool rebuilt = false;
                if (_uidToDbIdxCache == null || _uidCacheBeginPtr != beginPtr || _uidCacheCount != count)
                {
                    BuildUidToDbIdxCacheLocked(beginPtr, count);
                    rebuilt = true;
                }

                if (_uidToDbIdxCache.TryGetValue(uid, out int foundIdx))
                {
                    if (rebuilt || VerifyCachedSlot(beginPtr, count, foundIdx, uid))
                    {
                        dbIdx = foundIdx;
                        return true;
                    }

                    // Cache slot went stale (e.g., save reloaded at identical address/size) — rebuild once
                    BuildUidToDbIdxCacheLocked(beginPtr, count);
                    if (_uidToDbIdxCache.TryGetValue(uid, out foundIdx) && VerifyCachedSlot(beginPtr, count, foundIdx, uid))
                    {
                        dbIdx = foundIdx;
                        return true;
                    }
                }
            }

            return false;
        }

        private static string GetBatchProp(Dictionary<string, string> dict, params string[] keys)
        {
            if (dict == null || keys == null) return "";
            for (int i = 0; i < keys.Length; i++)
            {
                if (dict.TryGetValue(keys[i], out string v) && v != null)
                    return v;
            }
            return "";
        }

        public static bool TryParseDirectBatchRequest(string body, out List<RamDirectBatchRequestItem> items, out string parseError)
        {
            items = new List<RamDirectBatchRequestItem>();
            parseError = null;
            if (!MiniJson.TryParseEditsArray(body, out var rawList, out parseError))
                return false;

            items.Capacity = rawList.Count;
            for (int i = 0; i < rawList.Count; i++)
            {
                var d = rawList[i];
                if (d == null) continue;

                var item = new RamDirectBatchRequestItem
                {
                    Key = GetBatchProp(d, "key", "id"),
                    RefKey = GetBatchProp(d, "refKey", "ref_key"),
                    SectionGroup = GetBatchProp(d, "sectionGroup", "section_group"),
                    Path = GetBatchProp(d, "path", "pathLabel", "path_label"),
                    Name = GetBatchProp(d, "name", "field", "fieldName"),
                    Value = GetBatchProp(d, "value"),
                    ExpectedPrev = GetBatchProp(d, "expectedPrev", "expected_prev", "prevValue")
                };

                string modeRaw = GetBatchProp(d, "mode").Trim().ToLowerInvariant();
                item.Mode = string.IsNullOrEmpty(modeRaw) ? "set" : modeRaw;

                string uidStr = GetBatchProp(d, "uid");
                if (!string.IsNullOrWhiteSpace(uidStr)
                    && long.TryParse(uidStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out long parsedUid))
                {
                    item.Uid = parsedUid;
                }

                string dbIdxStr = GetBatchProp(d, "dbIndex", "dbIdx", "db_index", "db_idx");
                if (!string.IsNullOrWhiteSpace(dbIdxStr)
                    && int.TryParse(dbIdxStr.Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture, out int parsedDbIdx))
                {
                    item.DbIndex = parsedDbIdx;
                }

                items.Add(item);
            }

            return true;
        }

        public RamDirectBatchSummary ExecuteDirectBatch(IReadOnlyList<RamDirectBatchRequestItem> items)
        {
            var sw = Stopwatch.StartNew();
            int total = items?.Count ?? 0;
            var summary = new RamDirectBatchSummary
            {
                Ok = true,
                Total = total,
                Results = new List<RamDirectBatchItemResult>(total),
                WrittenUids = new HashSet<long>()
            };

            if (total == 0)
            {
                sw.Stop();
                summary.ElapsedMs = sw.ElapsedMilliseconds;
                return summary;
            }

            if (!IsReady)
            {
                if (!_circuitOpen && !_initCompleted) WarmupInBackground();
                string notReadyErr = _circuitOpen ? ("circuit_open:" + CircuitReason) : "ram_engine_not_ready";
                summary.Ok = false;
                for (int i = 0; i < total; i++)
                {
                    var it = items[i];
                    summary.Results.Add(new RamDirectBatchItemResult
                    {
                        Key = it?.Key ?? "",
                        Ok = false,
                        FallbackNeeded = true,
                        Code = "fallback_needed",
                        Error = notReadyErr,
                        Uid = it?.Uid ?? 0,
                        DbIndex = it?.DbIndex ?? -1
                    });
                    summary.FallbackNeeded++;
                }
                sw.Stop();
                summary.ElapsedMs = sw.ElapsedMilliseconds;
                return summary;
            }

            // Local per-batch person resolution cache avoids redundant RTTI/VirtualQuery checks
            // when editing multiple fields on the same player/staff within one batch call.
            var resolvedCache = new Dictionary<long, (bool ok, ResolvedPersonRam person, string err)>();

            for (int i = 0; i < total; i++)
            {
                var item = items[i];
                var res = new RamDirectBatchItemResult
                {
                    Key = item?.Key ?? ""
                };

                if (_circuitOpen)
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "circuit_open:" + CircuitReason;
                    res.Uid = item?.Uid ?? 0;
                    res.DbIndex = item?.DbIndex ?? -1;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                if (item == null)
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "null_item";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                string mode = string.IsNullOrWhiteSpace(item.Mode)
                    ? "set"
                    : item.Mode.Trim().ToLowerInvariant();
                if (_ramWritesDisabled && mode != "read")
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "ram_writes_disabled";
                    res.Uid = item.Uid;
                    res.DbIndex = item.DbIndex;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                // 1. Resolve uid & dbIdx
                long uid = item.Uid;
                int dbIdx = item.DbIndex;
                if ((uid <= 0 || dbIdx < 0) && !string.IsNullOrWhiteSpace(item.RefKey))
                {
                    if (TryParseRefKeyPerson(item.RefKey, out long rkUid, out int rkDbIdx))
                    {
                        if (uid <= 0) uid = rkUid;
                        if (dbIdx < 0 && rkDbIdx >= 0) dbIdx = rkDbIdx;
                    }
                }

                if (uid <= 0 || uid > int.MaxValue)
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "invalid_uid_or_refKey";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                if (dbIdx < 0)
                {
                    if (!TryFindPersonDbIdxByUid(uid, out dbIdx))
                    {
                        res.Uid = uid;
                        res.FallbackNeeded = true;
                        res.Code = "fallback_needed";
                        res.Error = "uid_not_found_in_ram";
                        summary.FallbackNeeded++;
                        summary.Results.Add(res);
                        continue;
                    }
                }

                res.Uid = uid;
                res.DbIndex = dbIdx;

                // 2. Gate 1: Verify dbIdx, uid, RTTI class & PLAYING_DATA vtable
                long cacheKey = ((long)dbIdx << 32) | (uint)uid;
                if (!resolvedCache.TryGetValue(cacheKey, out var cachedPerson))
                {
                    bool okRes = TryResolvePerson(dbIdx, uid, out var pRam, out string pErr);
                    cachedPerson = (okRes, pRam, pErr);
                    resolvedCache[cacheKey] = cachedPerson;
                }

                if (!cachedPerson.ok)
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = cachedPerson.err;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                var person = cachedPerson.person;

                // 3. Resolve field spec
                var spec = RamFieldRegistry.Resolve(item.SectionGroup, item.Path, item.Name, person.RamClass);
                if (spec == null)
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "unmapped_field";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }
                res.SpecKey = spec.CanonicalKey;

                if (mode != "set" && mode != "enforce_exact" && mode != "enforce_min" && mode != "enforce_max" && mode != "read")
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "unsupported_mode";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                // 4. Hard guard: FM27 locks 4 specialist staff attributes to 0 on Human Manager (NEVER touch RAM!)
                if (person.RamClass == PersonRamClass.HumanNonPlayer && RamFieldRegistry.IsHumanManagerLockedZeroSpec(spec))
                {
                    res.Ok = false;
                    res.Written = false;
                    res.Skipped = false;
                    res.FallbackNeeded = false;
                    res.PreviousValue = "0";
                    res.Value = "0";
                    res.DisplayValue = "0";
                    res.Engine = "ram";
                    res.Code = "write_rejected";
                    res.Error = "FM27 khóa chỉ số này trên HLV người chơi (chỉ đọc)";
                    summary.Results.Add(res);
                    continue;
                }

                // 4b. Per-field quarantine guard (skip RAM write immediately with 0 bytes touched)
                if (mode != "read" && IsFieldQuarantined(spec.CanonicalKey))
                {
                    string qReason = "field_quarantined:" + spec.CanonicalKey;
                    RecordFallback(qReason);
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = qReason;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                // 5. Read live raw + decoded pre-value
                if (!TryReadRawAndDecodedValue(person, spec, out int liveRawVal, out int livePreVal))
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "target_unreadable";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                string preStr = livePreVal.ToString(CultureInfo.InvariantCulture);
                res.PreviousValue = preStr;

                if (mode == "read")
                {
                    res.Ok = true;
                    res.Written = false;
                    res.Skipped = false;
                    res.FallbackNeeded = false;
                    res.Value = preStr;
                    res.DisplayValue = preStr;
                    res.Engine = "ram";
                    summary.Results.Add(res);
                    continue;
                }

                // 5b. Hard Pre-Write Raw Domain Sanity Gate: refuse mutation if live RAM raw value is garbage/pointer byte!
                bool isScaled = IsScaledFor(person, spec);
                if (!RamFieldCodec.IsLiveRawValueSaneForWrite(spec, liveRawVal, isScaled))
                {
                    RecordFieldMismatch(spec.CanonicalKey);
                    string saneErr = $"live_pre_value_out_of_sanity_domain({spec.CanonicalKey}:raw={liveRawVal})";
                    RecordFallback(saneErr);
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = saneErr;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                // 6. Parse requested integer target
                if (!RamFieldCodec.TryParseStrictInt(item.Value, out int targetVal))
                {
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "non_integer_requested_value";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                // 7. Optional ExpectedPrev safety check
                if (!string.IsNullOrEmpty(item.ExpectedPrev))
                {
                    bool parsedPrev = RamFieldCodec.TryParseStrictInt(item.ExpectedPrev, out int expectedPrev);
                    if (!parsedPrev || livePreVal != expectedPrev)
                    {
                        if (parsedPrev)
                        {
                            RecordFieldMismatch(spec.CanonicalKey);
                            RecordFallback($"pre_value_mismatch({spec.CanonicalKey}:ram={livePreVal},exp={expectedPrev})");
                        }
                        res.FallbackNeeded = true;
                        res.Code = "fallback_needed";
                        res.Error = "pre_value_mismatch";
                        summary.FallbackNeeded++;
                        summary.Results.Add(res);
                        continue;
                    }
                }

                // 8. Clamp/encode & evaluate enforce_exact / enforce_min / enforce_max
                int encoded = RamFieldCodec.EncodeFieldValue(spec, targetVal, isScaled, out int clampedTarget);

                if (mode == "enforce_exact" && livePreVal == clampedTarget)
                {
                    // Scaled 1..100 bytes decode via (raw+2)/5 (e.g. 18 == 88..92, 87 drops to 17).
                    // Silently top up eroded raw bytes (e.g. 88/89 -> 90, 98/99 -> 100) so a single
                    // FM27 training/CA tick can't push a frozen stat across the cliff edge to -1.
                    if (isScaled &&
                        (spec.Encoding == RamFieldEncoding.ByteScaledPlayer || spec.Encoding == RamFieldEncoding.ByteScaledNonPlayer) &&
                        liveRawVal < encoded)
                    {
                        IntPtr topAddr = ComputeFieldAddress(person, spec);
                        if (_mem.IsWritable(topAddr, 1))
                        {
                            _mem.WriteByte(topAddr, (byte)(encoded & 0xFF));
                            Interlocked.Increment(ref _writesCount);
                        }
                    }
                    res.Ok = true;
                    res.Written = false;
                    res.Skipped = true;
                    res.FallbackNeeded = false;
                    res.Value = preStr;
                    res.DisplayValue = preStr;
                    res.Engine = "ram";
                    summary.Skipped++;
                    summary.Results.Add(res);
                    continue;
                }

                if (mode == "enforce_min" && livePreVal >= clampedTarget)
                {
                    // When sitting right at the locked floor (e.g. display 18 with eroded raw 88),
                    // restore the centered raw cushion (90) without pushing toward 19 or spamming toasts.
                    if (livePreVal == clampedTarget &&
                        isScaled &&
                        (spec.Encoding == RamFieldEncoding.ByteScaledPlayer || spec.Encoding == RamFieldEncoding.ByteScaledNonPlayer) &&
                        liveRawVal < encoded)
                    {
                        IntPtr topAddr = ComputeFieldAddress(person, spec);
                        if (_mem.IsWritable(topAddr, 1))
                        {
                            _mem.WriteByte(topAddr, (byte)(encoded & 0xFF));
                            Interlocked.Increment(ref _writesCount);
                        }
                    }
                    res.Ok = true;
                    res.Written = false;
                    res.Skipped = true;
                    res.FallbackNeeded = false;
                    res.Value = preStr;
                    res.DisplayValue = preStr;
                    res.Engine = "ram";
                    summary.Skipped++;
                    summary.Results.Add(res);
                    continue;
                }

                if (mode == "enforce_max" && livePreVal <= clampedTarget)
                {
                    res.Ok = true;
                    res.Written = false;
                    res.Skipped = true;
                    res.FallbackNeeded = false;
                    res.Value = preStr;
                    res.DisplayValue = preStr;
                    res.Engine = "ram";
                    summary.Skipped++;
                    summary.Results.Add(res);
                    continue;
                }

                // 9. Verify writability, write byte/int16, and immediately readback-verify
                IntPtr targetAddr = ComputeFieldAddress(person, spec);
                int width = spec.Encoding == RamFieldEncoding.Int16Direct ? 2 : 1;
                if (!_mem.IsWritable(targetAddr, width))
                {
                    RecordFallback("target_page_not_writable");
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = "target_page_not_writable";
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                if (width == 2)
                    _mem.WriteInt16(targetAddr, (short)encoded);
                else
                    _mem.WriteByte(targetAddr, (byte)(encoded & 0xFF));

                if (!TryReadDecodedValue(person, spec, out int livePostVal) || livePostVal != clampedTarget)
                {
                    RecordFieldMismatch(spec.CanonicalKey);
                    string rbErr = $"post_readback_mismatch({spec.CanonicalKey}:got={livePostVal},exp={clampedTarget})";
                    RecordFallback(rbErr);
                    res.FallbackNeeded = true;
                    res.Code = "fallback_needed";
                    res.Error = rbErr;
                    summary.FallbackNeeded++;
                    summary.Results.Add(res);
                    continue;
                }

                ResetFieldMismatchStreak(spec.CanonicalKey);
                string postStr = livePostVal.ToString(CultureInfo.InvariantCulture);
                Interlocked.Increment(ref _writesCount);
                summary.Applied++;
                summary.WrittenUids.Add(uid);

                res.Ok = true;
                res.Written = true;
                res.Skipped = false;
                res.FallbackNeeded = false;
                res.Value = postStr;
                res.DisplayValue = postStr;
                res.Engine = "ram";
                summary.Results.Add(res);
            }

            sw.Stop();
            summary.ElapsedMs = sw.ElapsedMilliseconds;
            return summary;
        }

        public static string SerializeDirectBatchJson(RamDirectBatchSummary summary)
        {
            if (summary == null)
                return "{\"ok\":false,\"engine\":\"ram\",\"applied\":0,\"skipped\":0,\"fallbackNeeded\":0,\"total\":0,\"elapsedMs\":0,\"writtenUids\":[],\"results\":[]}";

            var sb = new StringBuilder(256 + (summary.Results?.Count ?? 0) * 160);
            sb.Append("{");
            sb.Append($"\"ok\":{(summary.Ok ? "true" : "false")},");
            sb.Append("\"engine\":\"ram\",");
            sb.Append($"\"applied\":{MiniJson.Num(summary.Applied)},");
            sb.Append($"\"skipped\":{MiniJson.Num(summary.Skipped)},");
            sb.Append($"\"fallbackNeeded\":{MiniJson.Num(summary.FallbackNeeded)},");
            sb.Append($"\"total\":{MiniJson.Num(summary.Total)},");
            sb.Append($"\"elapsedMs\":{MiniJson.Num(summary.ElapsedMs)},");

            sb.Append("\"writtenUids\":[");
            if (summary.WrittenUids != null && summary.WrittenUids.Count > 0)
            {
                bool firstUid = true;
                foreach (long uid in summary.WrittenUids)
                {
                    if (!firstUid) sb.Append(",");
                    firstUid = false;
                    sb.Append(MiniJson.Num(uid));
                }
            }
            sb.Append("],\"results\":[");

            var results = summary.Results;
            if (results != null)
            {
                for (int i = 0; i < results.Count; i++)
                {
                    if (i > 0) sb.Append(",");
                    var r = results[i];
                    sb.Append("{");
                    sb.Append($"\"key\":{MiniJson.Esc(r.Key ?? "")},");
                    sb.Append($"\"ok\":{(r.Ok ? "true" : "false")},");
                    sb.Append($"\"written\":{(r.Written ? "true" : "false")},");
                    sb.Append($"\"skipped\":{(r.Skipped ? "true" : "false")},");
                    sb.Append($"\"fallbackNeeded\":{(r.FallbackNeeded ? "true" : "false")},");
                    sb.Append($"\"previousValue\":{MiniJson.Esc(r.PreviousValue ?? "")},");
                    sb.Append($"\"value\":{MiniJson.Esc(r.Value ?? "")},");
                    sb.Append($"\"displayValue\":{MiniJson.Esc(r.DisplayValue ?? "")},");
                    sb.Append($"\"engine\":{MiniJson.Esc(r.Engine ?? "")},");
                    sb.Append($"\"code\":{MiniJson.Esc(r.Code ?? "")},");
                    sb.Append($"\"error\":{MiniJson.Esc(r.Error ?? "")},");
                    sb.Append($"\"uid\":{MiniJson.Num(r.Uid)},");
                    sb.Append($"\"dbIndex\":{MiniJson.Num(r.DbIndex)},");
                    sb.Append($"\"specKey\":{MiniJson.Esc(r.SpecKey ?? "")}");
                    sb.Append("}");
                }
            }

            sb.Append("]}");
            return sb.ToString();
        }

        private void AppendResilienceJsonFields(StringBuilder sb)
        {
            string[] qFields = GetQuarantinedFieldsSnapshot();
            sb.Append($",\"circuitOpen\":{(IsCircuitOpen ? "true" : "false")}");
            sb.Append($",\"circuitReason\":{MiniJson.Esc(CircuitReason)}");
            sb.Append($",\"ramWritesDisabled\":{(_ramWritesDisabled ? "true" : "false")}");
            sb.Append($",\"quarantineCount\":{MiniJson.Num(qFields.Length)}");
            sb.Append(",\"quarantinedFields\":[");
            for (int i = 0; i < qFields.Length; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append(MiniJson.Esc(qFields[i]));
            }
            sb.Append("]");
        }

        public string BuildStatusFragmentJson()
        {
            var sb = new StringBuilder(256);
            sb.Append("{");
            sb.Append($"\"ready\":{(IsReady ? "true" : "false")},");
            sb.Append($"\"peopleCount\":{MiniJson.Num(TryGetPeopleCount())},");
            sb.Append($"\"writes\":{MiniJson.Num(WritesCount)},");
            sb.Append($"\"fallbacks\":{MiniJson.Num(FallbacksCount)},");
            sb.Append($"\"resolutionMs\":{MiniJson.Num(_layout?.ResolutionMs ?? 0)},");
            sb.Append($"\"error\":{MiniJson.Esc(_layout?.Error ?? "")},");
            sb.Append($"\"lastFallback\":{MiniJson.Esc(LastFallbackReason)}");
            AppendResilienceJsonFields(sb);
            sb.Append("}");
            return sb.ToString();
        }

        public string BuildDiagnosticsJson(EntitySession activeSession)
        {
            if (!_initCompleted) InitializeSync();

            var sb = new StringBuilder(1024);
            sb.Append("{");
            sb.Append($"\"ok\":{(IsReady ? "true" : "false")},");
            sb.Append($"\"ready\":{(IsReady ? "true" : "false")},");
            sb.Append($"\"moduleBase\":{MiniJson.Esc($"0x{_moduleBase.ToInt64():X}")},");
            sb.Append($"\"resolutionMs\":{MiniJson.Num(_layout?.ResolutionMs ?? 0)},");
            sb.Append($"\"databaseRva\":{MiniJson.Esc($"0x{(_layout?.DatabaseInstanceRva ?? 0):X}")},");
            sb.Append($"\"personTableOffset\":{MiniJson.Num(_layout?.PersonTableOffset ?? 0)},");
            sb.Append($"\"personTableVecOffset\":{MiniJson.Num(_layout?.PersonTableVecOffset ?? 0)},");
            sb.Append($"\"peopleCount\":{MiniJson.Num(TryGetPeopleCount())},");
            sb.Append($"\"writes\":{MiniJson.Num(WritesCount)},");
            sb.Append($"\"fallbacks\":{MiniJson.Num(FallbacksCount)},");
            sb.Append($"\"error\":{MiniJson.Esc(_layout?.Error ?? "")},");
            sb.Append($"\"lastFallback\":{MiniJson.Esc(LastFallbackReason)}");
            AppendResilienceJsonFields(sb);

            if (IsReady && activeSession != null && !activeSession.IsDisposed
                && activeSession.Category == EntityCategory.Person
                && activeSession.DbIndex >= 0 && activeSession.Uid > 0)
            {
                sb.Append(",\"sessionAudit\":{");
                sb.Append($"\"canonicalId\":{MiniJson.Esc(activeSession.CanonicalId ?? "")},");
                sb.Append($"\"uid\":{MiniJson.Num(activeSession.Uid)},");
                sb.Append($"\"dbIdx\":{MiniJson.Num(activeSession.DbIndex)},");

                if (TryResolvePerson(activeSession.DbIndex, activeSession.Uid, out var person, out string resErr))
                {
                    sb.Append($"\"resolved\":true,");
                    sb.Append($"\"ramClass\":{MiniJson.Esc(person.RamClass.ToString())},");
                    sb.Append($"\"subObjOffset\":{MiniJson.Num(person.SubObjOffset)},");
                    sb.Append($"\"playerScaled\":{(person.PlayerScaled ? "true" : "false")},");
                    sb.Append($"\"nonPlayerScaled\":{(person.NonPlayerScaled ? "true" : "false")},");

                    int mapped = 0;
                    int matched = 0;
                    var mismatches = new List<string>();
                    var snapshot = activeSession.SnapshotFields;
                    if (snapshot != null)
                    {
                        for (int i = 0; i < snapshot.Count; i++)
                        {
                            var f = snapshot[i];
                            if (f == null || f.IsTableCell || f.Kind != "number") continue;
                            var spec = RamFieldRegistry.Resolve(f.SectionGroup, f.PathLabel, f.Name, person.RamClass);
                            if (spec == null) continue;
                            mapped++;
                            if (RamFieldCodec.TryParseStrictInt(f.Value, out int igeVal)
                                && TryReadDecodedValue(person, spec, out int ramVal))
                            {
                                if (ramVal == igeVal) matched++;
                                else mismatches.Add($"{spec.CanonicalKey}({f.Name}):ram={ramVal},ige={igeVal},ro={(f.IsReadOnly ? 1 : 0)}");
                            }
                        }
                    }

                    sb.Append($"\"mappedFields\":{MiniJson.Num(mapped)},");
                    sb.Append($"\"matchedFields\":{MiniJson.Num(matched)},");
                    sb.Append($"\"mismatchCount\":{MiniJson.Num(mismatches.Count)},");
                    sb.Append("\"mismatches\":[");
                    for (int i = 0; i < mismatches.Count; i++)
                    {
                        if (i > 0) sb.Append(",");
                        sb.Append(MiniJson.Esc(mismatches[i]));
                    }
                    sb.Append("]");
                }
                else
                {
                    sb.Append($"\"resolved\":false,\"error\":{MiniJson.Esc(resErr)}");
                }
                sb.Append("}");
            }

            sb.Append("}");
            return sb.ToString();
        }
    }
}
