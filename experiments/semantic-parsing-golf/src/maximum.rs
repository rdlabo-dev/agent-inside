use crate::graph::ParseResult;

pub(crate) const UNITS: &str = "頭|台|枚|册|本|liters|kilomètres|litres|litros|kilómetros|Kilometer|Liter|quilômetros|литров|километров|لتر|كيلومتر|लीटर|किलोमीटर|ลิตร|กิโลเมตร|lít|kilômét|리터|킬로미터|litre|kilometre";
pub(crate) const PARTICLES: &str = "de|of|von|のうち";

pub fn parse(source: &str) -> ParseResult<'_> {
    crate::prose::enrich(crate::small::parse_with(
        source,
        crate::small::Profile::Extended {
            units: UNITS,
            particles: PARTICLES,
        },
    ))
}
