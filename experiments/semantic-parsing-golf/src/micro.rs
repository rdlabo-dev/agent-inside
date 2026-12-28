use crate::graph::ParseResult;

// Japanese, English, Chinese, French, Spanish, German, Italian, Portuguese,
// Russian, Arabic, Hindi, Thai, Vietnamese, Korean, Turkish.
pub(crate) const PARTICLES: &str = "的|de|von|из|من|के|ของ|của|의";
pub(crate) const SCOPE: &str = "価格/一人あたり;价格/每人;prix/par personne;precio/por persona;Preis/pro Person;preço/por pessoa;цена/на человека;السعر/لكل شخص;कीमत/प्रति व्यक्ति;ราคา/ต่อคน;giá/mỗi người;가격/1인당;fiyat/kişi başına";
pub(crate) const ENTITIES: &str = "grenouille|grenouilles|rana|ranas|Frosch|Frösche|sapos|лягушек|ضفادع|मेंढक|กบ|ếch|개구리|kurbağa";
pub(crate) const UNITS: &str =
    "個|个|元|mètres|centimètres|metros|Meter|метров|متر|मीटर|เมตร|mét|미터|metre";
pub(crate) const MAX: &str = "至多|最多|au plus|como máximo|höchstens|no máximo|не более|على الأكثر|अधिकतम|ไม่เกิน|tối đa|이하|en fazla";
pub(crate) const MIN: &str = "至少|au moins|al menos|mindestens|no mínimo|не менее|على الأقل|कम से कम|อย่างน้อย|ít nhất|이상|en az";
pub(crate) const EXACT: &str = "ちょうど|exactly|恰好|exactement|exactamente|genau|ровно|بالضبط|ठीक|พอดี|đúng|정확히|tam olarak";
pub(crate) const RANGE: &str = "〜|～|–|to|至|à|a|bis|até|до|إلى|से|ถึง|đến|에서|ila";
pub(crate) const COMPARISON: &str = "より多い|more than|多于|plus de|más de|mehr als|mais de|больше|أكثر من|से अधिक|มากกว่า|hơn|초과|daha fazla";
pub(crate) const CONDITION: &str = "場合|if|如果|si|wenn|se|если|إذا|यदि|ถ้า|nếu|만약|eğer";
pub(crate) const NEGATION: &str =
    "しないで|don't|do not|not|不要|ne pas|no|nicht|não|не|لا|मत|อย่า|đừng|하지 마|yapma";
pub(crate) const INCLUDES: &str = "込み|including|包括|incluant|incluyendo|inklusive|incluso|incluindo|включая|شامل|सहित|รวม|bao gồm|포함|dahil";
pub(crate) const EXCLUDES: &str = "を除く|excluding|不包括|hors|excluyendo|ohne|exceto|кроме|باستثناء|के बिना|ไม่รวม|không gồm|제외|hariç";

pub fn parse(source: &str) -> ParseResult<'_> {
    crate::small::parse_with(source, crate::small::Profile::Micro)
}
