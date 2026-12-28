// Local spellings only. No language gate, entity resolution or intent.
pub const LOWER: &[&str] = &[
    "at least",
    "au moins",
    "mindestens",
    "al menos",
    "最低",
    "至少",
    "最少",
    "최소",
    "อย่างน้อย",
    "ít nhất",
    "לפחות",
    "कम से कम",
    "অন্তত",
    "en az",
    "vähintään",
    "≥",
    ">=",
    "≧",
];
pub const UPPER: &[&str] = &[
    "at most",
    "no more than",
    "au plus",
    "höchstens",
    "como máximo",
    "最大",
    "至多",
    "最多",
    "최대",
    "ไม่เกิน",
    "nhiều nhất",
    "לכל היותר",
    "अधिकतम",
    "সর্বোচ্চ",
    "en fazla",
    "enintään",
    "≤",
    "<=",
    "≦",
];
#[rustfmt::skip]
pub const UNITS: &[&str] = &[
    "%", "％", "‰", "℃", "°C", "°F",
    "km", "mm", "cm", "kWh", "kg/m²", "USD",
    "EUR", "JPY", "GBP", "CNY", "INR", "minutes",
    "hours", "days", "weeks", "years", "Minuten", "Stunden",
    "Tage", "Jahre", "jours", "ans", "días", "años",
    "リットル", "キロ", "公斤", "千克", "公分", "公里",
    "시간", "킬로그램", "ลิตร", "กิโลกรัม", "كغ", "ק״ג",
    "किलो", "কেজি", "litraa", "litros", "kg/m³", "時間",
    "年度", "年間", "か月", "ヶ月", "年", "時",
    "分", "日", "月", "円", "秒",
];

// Only physical measures can bind a following "of" phrase.
#[rustfmt::skip]
pub const MEASURES: &[&str] = &[
    "kg", "mg", "g", "mL", "ml", "kilograms",
    "kilogram", "grams", "litres", "liters", "cups", "cup",
    "litre",
];

// Bare noun heads require a lexical match. No generic "next token" fallback.
#[rustfmt::skip]
pub const COUNT: &[&str] = &[
    "frogs", "birds", "people", "guests", "tickets", "seats",
    "rooms", "bottles", "tables", "books", "items", "grenouilles",
    "personnes", "chambres", "bouteilles", "places", "billets", "oiseaux",
    "Frösche", "Personen", "Zimmer", "Flaschen", "Tickets", "Vögel",
    "ranas", "personas", "habitaciones", "botellas", "entradas", "mesas",
    "pájaros", "vé", "phòng", "người", "khách", "chai",
    "ếch", "ضفدعًا", "ضفادع", "غرف", "أشخاص", "تذاكر",
    "צפרדעים", "חדרים", "כרטיסים", "מקומות", "मेंढक", "लोग",
    "कमरे", "टिकट", "ব্যাঙ", "ঘর", "টিকিট", "kurbağa",
    "kişi", "oda", "bilet", "sammakkoa", "henkilöä", "huonetta",
    "lippua", "ที่นั่ง", "คน",
];
