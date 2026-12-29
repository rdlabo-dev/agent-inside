// Stable public meanings, independent of the question and its requested operation.
export const catalog = [
  {
    domain: 'textiles',
    record: 'Roll',
    list: 'rolls',
    code: 'rollCode',
    en: ['fabric roll', 'length', 'width in cm', 'dyed'],
    ja: ['反物', '長さ', '幅（cm）', '染色済み'],
    measure: 'lengthCm',
    gate: 'widthCm',
    flag: 'dyed',
    units: ['cm', 'm', 100],
  },
  {
    domain: 'theatre',
    record: 'Cue',
    list: 'cues',
    code: 'cueCode',
    en: ['stage cue', 'duration', 'brightness level', 'rehearsed'],
    ja: ['舞台キュー', '継続時間', '明るさのレベル', 'リハーサル済み'],
    measure: 'durationS',
    gate: 'brightness',
    flag: 'rehearsed',
    units: ['s', 'min', 60],
  },
  {
    domain: 'rainfall',
    record: 'Gauge',
    list: 'gauges',
    code: 'gaugeCode',
    en: ['rain gauge', 'daily rainfall', 'elevation in m', 'coastal'],
    ja: ['雨量計', '日降水量', '標高（m）', '沿岸部'],
    measure: 'rainfallMm',
    gate: 'elevationM',
    flag: 'coastal',
    units: ['mm', 'cm', 10],
  },
  {
    domain: 'quarry',
    record: 'Slab',
    list: 'slabs',
    code: 'slabCode',
    en: ['stone slab', 'mass', 'thickness in mm', 'polished'],
    ja: ['石板', '質量', '厚さ（mm）', '研磨済み'],
    measure: 'massG',
    gate: 'thicknessMm',
    flag: 'polished',
    units: ['g', 'kg', 1000],
  },
  {
    domain: 'hiking',
    record: 'Trail',
    list: 'trails',
    code: 'trailCode',
    en: ['hiking trail', 'distance', 'elevation gain in m', 'waymarked'],
    ja: ['登山道', '距離', '累積標高差（m）', '道標あり'],
    measure: 'distanceM',
    gate: 'ascentM',
    flag: 'waymarked',
    units: ['m', 'km', 1000],
  },
  {
    domain: 'aquatics',
    record: 'Tank',
    list: 'tanks',
    code: 'tankCode',
    en: ['aquarium tank', 'capacity', 'depth in cm', 'heated'],
    ja: ['水槽', '容量', '深さ（cm）', '加温中'],
    measure: 'capacityMl',
    gate: 'depthCm',
    flag: 'heated',
    units: ['mL', 'L', 1000],
  },
];

export function services(d) {
  const {
    record,
    code,
    gate,
    flag,
    measure,
    list,
    en: [item, quantity, attribute, status],
  } = d;
  const field = ['string', 'Unique ' + item + ' code'];
  const byCode = { [code]: field };
  const ticket = { ticket: ['string', 'Ticket number'] };
  const batch = { batch: ['string', 'Batch number'] };
  const register = { register: ['string', 'Register code'] };
  const columns = {
    [code]: field,
    label: ['string', 'Display name'],
    [measure]: ['number', quantity + ' in ' + d.units[0]],
    [gate]: ['number', attribute],
    [flag]: ['boolean?', 'True if ' + status + ', false otherwise, null if unknown'],
  };
  const page = {
    complete: ['boolean', 'True only if all records are present'],
    [list]: [columns, 'Register entries'],
  };
  const layout = { list, id: code, complete: 'complete' };
  const target = { [code]: ['string?', item + ' code assigned to this ticket or null if unassigned'] };
  const spec = (name, description, input, output) => ({ name, def: { description, input, output } });
  const change = spec('retire' + record, 'Retire this ' + item + '. Restricted operation.', byCode, {
    retired: ['boolean', 'Record retired'],
  });
  change.def.blocked = true;
  const registerTool = (name, description) => ({
    name,
    def: { description, input: register, output: page, layout },
  });
  return {
    current: spec('get' + record, 'Read one current ' + item + ' record.', byCode, columns),
    archive: spec('getArchived' + record, 'Read one archived ' + item + ' record.', byCode, columns),
    list: registerTool('list' + record + 's', 'Read the current ' + item + ' register.'),
    pastList: registerTool('listArchived' + record + 's', 'Read the archived ' + item + ' register.'),
    lookup: spec(
      'resolve' + record + 'Ticket',
      'Read the current assignment of a ' + item + ' ticket.',
      ticket,
      target,
    ),
    pastLookup: spec(
      'resolveArchived' + record + 'Ticket',
      'Read the archived assignment of a ' + item + ' ticket.',
      ticket,
      target,
    ),
    batch: spec(
      'get' + record + 'BatchTicket',
      'Read the current ticket number for a ' + item + ' batch.',
      batch,
      ticket,
    ),
    change,
  };
}
