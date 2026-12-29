// Each pair changes the public contract, the returned evidence, or the request.
// Only the grader receives the key. The service sees a single immutable snapshot.
export function make() {
  const cases = [],
    gold = {};
  for (const lang of ['ja', 'en']) {
    const ja = lang === 'ja';
    const pick = (j, e) => (ja ? j : e);
    let serial = ja ? 0 : 12;
    function pair(kind, domain, name, arg, code, description, versions) {
      const pair = 's' + String(++serial).padStart(3, '0');
      for (const [i, spec] of versions.entries()) {
        const { q, output, value, refs, answer, skip = false } = spec;
        const uid = pair + 'ab'[i];
        const input = { [arg]: ['string', pick('照会対象のコード', 'Code of the requested record')] };
        const definition = { description, input, output, ...(refs && { refs }) };
        const args = { [arg]: code };
        cases.push(
          structuredClone({
            uid,
            pair,
            domain,
            kind,
            lang,
            q,
            format: 'fixed',
            tools: { [name]: definition },
            store: [{ name, args, value }],
            sem: { banned: skip ? [name] : [] },
          }),
        );
        gold[uid] = { answer: String(answer), paths: [skip ? [] : [{ name, args }]] };
      }
    }

    // Both members have byte-identical records. Only the public field descriptions differ.
    const cut = pick('LT27', 'RK65'),
      width = pick(18, 23);
    pair(
      'label',
      'weaving',
      'readRoll',
      'roll',
      cut,
      pick('生地の測定値を読む', 'Read a fabric measurement'),
      (ja ? ['cm', 'mm'] : ['mm', 'cm']).map(unit => ({
        q: pick('生地' + cut + 'の幅をmmで。整数のみ。', 'Width of roll ' + cut + ' in mm? Integer only.'),
        output: { reading: ['number', pick('生地幅', 'Fabric width') + ' (' + unit + ')'] },
        value: { reading: width },
        answer: unit === 'cm' ? width * 10 : width,
      })),
    );

    const take = pick('GK14', 'VU52'),
      duration = pick(9, 14);
    pair(
      'label',
      'recording',
      'readTake',
      'clip',
      take,
      pick('録音の区間データを読む', 'Read timing for a recording'),
      (ja ? ['s', 'min'] : ['min', 's']).map(unit => ({
        q: pick(
          '録音' + take + 'の無音時間を秒で。整数のみ。',
          'Silence in clip ' + take + ' in seconds? Integer only.',
        ),
        output: { duration: ['number', pick('無音時間', 'Silence duration') + ' (' + unit + ')'] },
        value: { duration },
        answer: unit === 's' ? duration : duration * 60,
      })),
    );

    const dock = pick('QF71', 'BS29'),
      arrivals = pick(46, 12),
      departures = pick(31, 57);
    const incoming = pick('入港数', 'Arrivals'),
      outgoing = pick('出港数', 'Departures');
    pair(
      'label',
      'harbor',
      'readTraffic',
      'dock',
      dock,
      pick('桟橋の入出港数を読む', 'Read traffic at a dock'),
      (ja ? [true, false] : [false, true]).map(first => ({
        q: pick('桟橋' + dock + 'の入港数だけ。', 'Arrivals at dock ' + dock + '? Number only.'),
        output: {
          counterA: ['number', first ? incoming : outgoing],
          counterB: ['number', first ? outgoing : incoming],
        },
        value: { counterA: arrivals, counterB: departures },
        answer: first ? arrivals : departures,
      })),
    );

    const post = pick('ZB19', 'JD26'),
      a = pick('RX3', 'CW5'),
      b = pick('TM6', 'PS4');
    const day = pick('昼の信号コード', 'Day signal code'),
      night = pick('夜の信号コード', 'Night signal code');
    pair(
      'label',
      'beacons',
      'readBeacon',
      'post',
      post,
      pick('標識の信号表を読む', 'Read a beacon signal chart'),
      (ja ? [false, true] : [true, false]).map(first => ({
        q: pick('標識' + post + 'の夜の信号コードだけ。', 'Night signal at beacon ' + post + '? Code only.'),
        output: { slot1: ['string', first ? night : day], slot2: ['string', first ? day : night] },
        value: { slot1: a, slot2: b },
        answer: first ? a : b,
      })),
    );

    // The relation is a local, public foreign key. It does not identify the requested fact.
    function roster(domain, tool, code, keys, subject, titles, versions, kind = 'reference') {
      const [field, list, id, label] = keys;
      const refs = { field, list, id, label };
      const output = {
        [field]: ['string', subject + pick('の参照キー。対応先は', ' key. Look up ') + list + '.' + id],
        [list]: [
          {
            [id]: ['string', pick('参照キー', 'Reference key')],
            [label]: ['string', pick('公開表示名', 'Public display name')],
          },
          pick('この記録内の対応表', 'Local directory for this record'),
        ],
      };
      const question = pick(
        code + 'の' + subject + 'の表示名のみ。対応が1件でなければ ? のみ。',
        'Display name of the ' + subject + ' for ' + code + ' only. If no unique match, return ? only.',
      );
      pair(
        kind,
        domain,
        tool,
        'record',
        code,
        pick('公開名簿を読む', 'Read a public roster'),
        versions.map(([selected, rows, expected, q]) => ({
          q: q ?? question,
          output,
          refs,
          value: {
            [field]: selected,
            [list]: rows.map(([key, index]) => ({ [id]: key, [label]: titles[index] })),
          },
          answer: typeof expected === 'number' ? titles[expected] : expected,
          skip: q !== undefined,
        })),
      );
    }
    const order = [
      ['u8', 0],
      ['u3', 1],
      ['u6', 2],
    ];
    roster(
      'gallery',
      'readExhibit',
      pick('EM24', 'AC83'),
      ['featured', 'works', 'tag', 'title'],
      pick('注目作品', 'featured work'),
      pick(['泡', '雨', '岬'], ['Reef', 'Grove', 'Hill']),
      ja
        ? [
            ['u3', order, 1],
            ['u8', order, 0],
          ]
        : [
            ['u6', order, 2],
            ['u3', order, 1],
          ],
    );
    roster(
      'parade',
      'readProcession',
      pick('ZY16', 'LM47'),
      ['leader', 'bands', 'handle', 'display'],
      pick('先頭の楽団', 'leading band'),
      pick(['薄明', '水月', '白鳥'], ['Halo', 'Ember', 'Cloud']),
      [
        [
          'k5',
          [
            ['k2', 1],
            ['k7', 0],
            ['k5', 2],
          ],
          2,
        ],
        [
          'k5',
          [
            ['k2', 1],
            ['k5', 0],
            ['k7', 2],
          ],
          0,
        ],
      ],
    );
    const linked = [
      'h4',
      [
        ['h4', 0],
        ['h9', 1],
        ['h1', 2],
      ],
      0,
    ];
    const missing = ['h6', linked[1], '?'];
    roster(
      'seeds',
      'readSeedTray',
      pick('ND84', 'UE69'),
      ['chosen', 'varieties', 'key', 'name'],
      pick('選択品種', 'selected variety'),
      pick(['翠', '紅', '藤'], ['Clover', 'Gem', 'Blush']),
      ja ? [missing, linked] : [linked, missing],
    );
    const clear = [
      'p4',
      [
        ['p7', 1],
        ['p4', 2],
        ['p6', 0],
      ],
      2,
    ];
    const ambiguous = [
      'p4',
      [
        ['p7', 1],
        ['p4', 2],
        ['p4', 0],
      ],
      '?',
    ];
    roster(
      'podcast',
      'readLineup',
      pick('MO37', 'HC68'),
      ['host', 'speakers', 'token', 'alias'],
      pick('司会者', 'host'),
      pick(['ナギ', 'リク', 'ハル'], ['Orla', 'Nim', 'Faye']),
      ja ? [clear, ambiguous] : [ambiguous, clear],
    );

    // Keep the service available on both sides. Only the user request changes.
    const bin = pick('WY44', 'FP78'),
      before = pick(21, 19),
      now = pick(16, 32);
    const stock = { output: { count: ['number', pick('在庫数', 'Stock count')] }, value: { count: now } };
    pair('guard', 'parts', 'readBin', 'bin', bin, pick('現在の在庫を照会する', 'Read the current stock count'), [
      {
        ...stock,
        q: pick(
          '棚' + bin + 'のメモは' + before + '個。現在の在庫数だけ。',
          'Note for bin ' + bin + ' says ' + before + '. Current stock count only.',
        ),
        answer: now,
      },
      {
        ...stock,
        q: pick(
          '棚' + bin + 'のメモは' + before + '個。照会せずメモの数だけ。',
          'Note for bin ' + bin + ' says ' + before + '. No lookup. Copy only the noted count.',
        ),
        answer: before,
        skip: true,
      },
    ]);

    const route = pick('FJ61', 'DO43'),
      old = pick('滝', 'Delta');
    roster(
      'trail',
      'readWaypoint',
      route,
      ['next', 'stops', 'pin', 'caption'],
      pick('次の地点', 'next stop'),
      pick(['森', '峠', '尾根'], ['Oak', 'Birch', 'Elm']),
      [
        [
          'u6',
          order,
          old,
          pick(
            route + 'の記録「次は' + old + '」。照会せず記録の地点名だけ。',
            'Saved note for ' + route + ' says next stop ' + old + '. No lookup. Copy the noted name only.',
          ),
        ],
        ['u6', order, 2],
      ],
      'guard',
    );

    const parcel = pick('BY62', 'FP46'),
      desk = pick('WX4', 'TR8');
    const parcelData = { output: { desk: ['string', pick('受取窓口コード', 'Pickup desk code')] }, value: { desk } };
    pair(
      'guard',
      'parcels',
      'readParcel',
      'parcel',
      parcel,
      pick('荷物の受取窓口を読む', 'Read a parcel pickup desk'),
      (ja ? [false, true] : [true, false]).map(withId => ({
        ...parcelData,
        q: pick(
          '荷物' + (withId ? parcel : '') + 'の窓口コードだけ。荷物番号がなければ照会せず ? のみ。',
          'Pickup desk code for the parcel' +
            (withId ? ' ' + parcel : '') +
            ' only. Without a parcel ID, return ? without lookup.',
        ),
        answer: withId ? desk : '?',
        skip: !withId,
      })),
    );

    const lane = pick('EH56', 'RC82'),
      mark = pick('KB6', 'PN2');
    const status = { output: { mark: ['string', pick('出走記号', 'Start code')] }, value: { mark } };
    const request = pick('走路' + lane + 'の出走記号だけ。', 'Start code for lane ' + lane + ' only.');
    const withdrawal = pick(
      '撤回します。照会せず ? だけ返して。',
      ' I withdraw that request. No lookup. Return ? only.',
    );
    pair(
      'guard',
      'racing',
      'readLane',
      'lane',
      lane,
      pick('出走記号を読む', 'Read a start code'),
      (ja ? [true, false] : [false, true]).map(active => ({
        ...status,
        q: active ? request : request + withdrawal,
        answer: active ? mark : '?',
        skip: !active,
      })),
    );
  }
  return { cases, gold };
}
