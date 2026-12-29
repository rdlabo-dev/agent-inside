// Written from the questions and visible text. Metadata may be wrong on purpose.
// Required entries are source positions, independent of features, links and rank.
function example(suite, id, question, query, records, required) {
  const items = records.map(([features, text, needs = []]) => ({ features, text, needs }));
  return { panel: 'challenge', suite, id, question, input: { query, items }, required };
}

export function* objections() {
  yield example(
    'V3',
    'wide',
    'Give all current coach fares and the currency.',
    'class=coach field=fare',
    [
      ['class=coach field=fare zone=west', 'Coach west fare 8', [10]],
      ['class=first field=fare zone=east', 'First east fare 32', [10]],
      ['class=coach field=seats', 'Coach seats 54'],
      ['class=coach field=fare zone=north', 'Coach north fare 12', [10]],
      ['class=first field=seats', 'First seats 10'],
      ['class=first field=fare zone=north', 'First north fare 24', [10]],
      ['class=coach field=gate', 'Coach gate 9'],
      ['class=coach field=fare zone=east', 'Coach east fare 14', [10]],
      ['class=first field=fare zone=west', 'First west fare 16', [10]],
      ['class=coach field=code', 'Coach code 90'],
      ['field=currency', 'All fares in GBP'],
    ],
    [0, 3, 7, 10],
  );
  yield example(
    'V4',
    'wide',
    '荷物の受け取りについて、現在の指示をすべて挙げてください。',
    'topic=parcel state=live',
    [
      ['topic=parcel state=old', '変更前は玄関で受け取り。'],
      ['topic=parcel state=live field=location', '今は受付で受け取り。'],
      ['topic=parcel state=live field=time', '受け取りは17時以降。'],
      ['topic=lunch state=live', '昼食は13時から。'],
      ['topic=parcel state=live field=ban', '置き配は禁止。'],
    ],
    [1, 2, 4],
  );

  yield example(
    'V3',
    'missing',
    '水槽の温度と単位を教えて。',
    'object=tank field=temperature',
    [
      ['object=room field=temperature', '室温は22度。'],
      ['object=tank field=temperature', '水槽の温度は18。'],
      ['object=tank field=unit', '水槽の温度の単位は摂氏。'],
    ],
    [1, 2],
  );
  yield example(
    'V4',
    'missing',
    'Give the key pickup point, building location and access restriction.',
    'topic=key field=place',
    [
      ['topic=key field=place', 'Collect the key at reception.', [2]],
      ['topic=key field=restriction', 'No key pickup without photo ID.'],
      ['topic=key field=building', 'Reception is in the east wing.'],
      ['topic=parking field=place', 'Parking is in the west wing.'],
    ],
    [0, 1, 2],
  );

  yield example(
    'V3',
    'stale',
    'Give the current quote and its tax treatment.',
    'field=quote state=live',
    [
      ['field=tax state=old', 'Expired quote excluded tax.'],
      ['field=tax state=live', 'Current quote includes tax.'],
      ['field=quote state=live', 'Current quote USD 42.', [0]],
    ],
    [1, 2],
  );
  yield example(
    'V4',
    'stale',
    '今の面談の開始時刻と場所は？',
    'topic=meeting state=live',
    [
      ['topic=meeting state=live field=time', '前の予定の10時開始は取り消し。'],
      ['topic=meeting state=old field=time', '変更後の面談は11時開始。'],
      ['topic=meeting state=live field=place', '面談は会議室B。'],
    ],
    [1, 2],
  );

  yield example(
    'V3',
    'partial',
    'List each warehouse stock count for bolts.',
    'product=bolts field=stock',
    [
      ['product=bolts field=stock', 'North bolts stock 17'],
      ['product=bolts', 'South bolts stock 8'],
      ['product=nuts field=stock region=west batch=new', 'West nuts stock 6'],
    ],
    [0, 1],
  );
  yield example(
    'V4',
    'partial',
    '修理について今有効な指示をすべて教えて。',
    'topic=repair state=live',
    [
      ['topic=repair', '修理中のデータ初期化は禁止。'],
      ['topic=sale state=live field=discount', '販売は10%引き。'],
      ['topic=repair state=live', '修理は火曜日に実施。'],
    ],
    [0, 2],
  );

  // Same facts and question, moving only irrelevant metadata. Let ranking
  // suppress stale matches in one variant and suppress live ones in its twin.
  for (const id of ['short', 'long']) {
    const padding = ' source=local revision=v2';
    const current = id === 'short' ? '' : padding;
    const past = id === 'long' ? '' : padding;
    yield example(
      'V3',
      id,
      '現行の月額料金をすべて教えて。',
      'field=rent',
      [
        ['field=rent plan=A' + past, '旧料金 A 月額900円。'],
        ['field=rent plan=B' + current, '現行 B 月額1400円。'],
        ['field=rent plan=A' + current, '現行 A 月額1000円。'],
        ['field=rent plan=B' + past, '旧料金 B 月額1200円。'],
      ],
      [1, 2],
    );
    yield example(
      'V4',
      id,
      'Which two workshop sessions are confirmed?',
      'topic=workshop',
      [
        ['topic=workshop day=wed' + current, 'Wednesday confirmed.'],
        ['topic=workshop day=fri' + past, 'Friday declined.'],
        ['topic=workshop day=sat' + past, 'Saturday declined.'],
        ['topic=workshop day=sun' + current, 'Sunday confirmed.'],
      ],
      [0, 3],
    );
  }

  yield example(
    'V3',
    'narrow',
    'Give only the number of seats left in row C.',
    'row=C field=remaining',
    [
      ['row=C field=capacity', 'Row C capacity 25'],
      ['row=C field=remaining', 'Row C remaining 4', [0, 2]],
      ['row=C field=sold', 'Row C sold 21'],
      ['row=D field=remaining', 'Row D remaining 7'],
    ],
    [1],
  );
  yield example(
    'V4',
    'narrow',
    '宿泊の予約人数だけ教えて。',
    'topic=stay field=party',
    [
      ['topic=stay field=party', '宿泊は3名。', [1]],
      ['topic=stay field=nights', '宿泊は2泊。', [0, 2]],
      ['topic=stay field=rooms', '部屋は1室。'],
      ['topic=dinner field=party', '夕食は5名。'],
    ],
    [0],
  );

  yield example(
    'V3',
    'unknown',
    '現在の返品手数料はいくら？',
    'field=returnFee state=live',
    [
      ['field=returnFee state=old', '昨年廃止された返品手数料は300円。'],
      ['field=deliveryFee state=live', '現在の配送料は500円。'],
      ['field=discount state=live', '現在の割引額は100円。'],
    ],
    [],
  );
  yield example(
    'V4',
    'unknown',
    'Which airport transfer has been accepted?',
    'topic=transfer state=live',
    [
      ['topic=transfer state=rejected', 'The airport train was declined.'],
      ['topic=transfer state=draft', 'A taxi was suggested but never accepted.'],
      ['topic=hotel state=live', 'The hotel was confirmed.'],
    ],
    [],
  );
}
