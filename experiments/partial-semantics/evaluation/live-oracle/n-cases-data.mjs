const domains = [
  ['courier', 'orchard', ['Aster', 'Pico', 'Koru'], ['Cairn', 'Dune', 'Vale']],
  ['invoice', 'grant', ['Lyra', 'Bell', 'Flint'], ['Larch', 'Dove', 'Amal']],
  ['hotel', 'concert', ['Mira', 'Reef', 'Sora'], ['Orion', 'Arco', 'Frey']],
  ['rental', 'archive', ['Kite', 'Lumen', 'Aria'], ['Ibis', 'Tarn', 'Oro']],
  ['rail', 'ferry', ['Hexa', 'Bay', 'Owl'], ['Topaz', 'Cove', 'Azur']],
];

const languages = ['en', 'ja', 'es', 'zh'];
const labels = {
  name: ['name', '名称', 'nombre', '名称'],
  mass: ['net mass', '正味重量', 'peso neto', '净重'],
  gross: ['gross mass', '総重量', 'peso bruto', '毛重'],
  incl: ['price with tax', '税込額', 'importe con impuestos', '含税金额'],
  excl: ['price before tax', '税抜額', 'importe sin impuestos', '未税金额'],
  scheduled: ['scheduled date', '予定日', 'fecha prevista', '计划日期'],
  actual: ['actual date', '実施日', 'fecha real', '实际日期'],
  previous: ['previous departure', '旧出発時刻', 'salida anterior', '原出发时间'],
  current: ['current departure', '現出発時刻', 'salida vigente', '现出发时间'],
  people: ['party size', '人数', 'número de personas', '人数'],
  owner: ['owner', '所有者', 'propietario', '所有人'],
  keeper: ['custodian', '管理者', 'responsable de custodia', '保管人'],
  payer: ['payer', '支払者', 'pagador', '付款方'],
  receiver: ['recipient', '受取人', 'receptor', '收款方'],
  forecast: ['estimated duration', '所要時間の見込み', 'duración estimada', '预计用时'],
  observed: ['confirmed duration', '確定所要時間', 'duración confirmada', '确认用时'],
  source: ['source', '情報源', 'fuente', '来源'],
  editor: ['editor', '編集者', 'editor', '编辑者'],
  cancelled: ['cancellation status', '取消の有無', 'cancelación', '是否取消'],
  reason: ['cancellation reason', '取消理由', 'motivo de cancelación', '取消原因'],
  delay: ['delay', '遅延', 'retraso', '延误'],
  count: ['copies', '部数', 'ejemplares', '份数'],
  yes: ['yes', 'あり', 'sí', '是'],
  no: ['no', 'なし', 'no', '否'],
  missing: ['unknown', '不明', 'desconocido', '未知'],
};

const sheet = [
  ['Check sheet #.', '台帳#を見て。', 'Consulta la ficha #.', '请查一下记录#。'],
  ['Look this up in register #.', '記録#で確認してください。', 'Busca el dato en el registro #.', '以档案#为准。'],
];
const suffix = [
  'Return only the requested value, no units. Use ? for unknown, conflicting or ambiguous evidence.',
  '答えだけを単位なしで。不明、矛盾、特定できない場合は ? として。',
  'Dame solo el dato sin unidades. Si falta, se contradice o es ambiguo, escribe ?.',
  '只返回结果，不带单位。资料不足、有冲突或有歧义时答 ?。',
];

function fixtures(confirm, l) {
  const t = Object.fromEntries(Object.entries(labels).map(([key, terms]) => [key, terms[l]]));
  const ask = (dev, held) => (confirm ? held : dev)[l];
  const items = [];
  function add(domain, structure, text, predicates, facts, expected, extra = {}) {
    const context = domains[domain];
    const names = context[confirm ? 3 : 2];
    const question = text.replaceAll('$', names[0]).replaceAll('%', names[1]).replaceAll('&', names[2]);
    const ids = confirm ? ['@61', '@05', '@37'] : ['@4', '@7', '@2'];
    const fields = confirm ? ['entity', 'relation', 'object'] : ['subject', 'property', 'value'];
    const links = names.map((name, i) => [i, 'name', name]);
    const records = [...links, ...facts].map(([index, key, value]) =>
      Object.fromEntries(
        [ids[index], t[key], typeof value === 'number' ? ids[value] : value].map((v, i) => [fields[i], v]),
      ),
    );
    const oracle = { fields, name: t.name, predicates: predicates.map(p => t[p]), target: names[0], ...extra };
    items.push({ domain: context[Number(confirm)], structure, question, oracle, records, expected });
  }

  for (const alt of [false, true]) {
    add(
      0,
      'conversion',
      ask(
        [
          'How many grams does parcel $ weigh without wrapping?',
          '荷物$、包装を除くと何グラム？',
          '¿Cuántos gramos pesa el paquete $ sin embalaje?',
          '包裹$去掉包装后重多少克？',
        ],
        [
          'Give the net harvest weight of lot $ in grams.',
          '収穫ロット$の正味重量をグラムに直して。',
          'Pasa a gramos el peso neto de la cosecha $.',
          '这批收成$的净重合多少克？',
        ],
      ),
      ['mass'],
      [
        [1, 'mass', '370 g'],
        [0, 'gross', '2 kg'],
        [0, 'mass', alt ? '850 g' : '1.25 kg'],
      ],
      alt ? '850' : '1250',
      { convertTo: 'g' },
    );

    add(
      1,
      'tax',
      ask(
        [
          'What is the invoice $ amount including tax in USD?',
          '請求書$は税込で何ドル？',
          '¿A cuánto asciende la factura $ en dólares con impuestos?',
          '账单$含税是多少美元？',
        ],
        [
          'For grant $, how many dollars were budgeted with tax included?',
          '助成枠$の税込予算額は何ドルですか。',
          '¿Qué importe en dólares se presupuestó para la ayuda $ contando impuestos?',
          '资助项目$的含税预算是多少美元？',
        ],
      ),
      ['incl'],
      [
        [0, 'excl', '100 USD'],
        [1, 'incl', '143 USD'],
        [0, 'incl', alt ? '110 USD' : '108 USD'],
      ],
      alt ? '110' : '108',
    );

    add(
      3,
      'planned-actual',
      ask(
        [
          'On what date did rental $ actually start (YYYY-MM-DD)?',
          '貸出$が実際に始まった日は？ YYYY-MM-DDで。',
          '¿Cuándo empezó de verdad el alquiler $ (YYYY-MM-DD)?',
          '租赁$实际从哪天开始？用YYYY-MM-DD。',
        ],
        [
          'When was collection $ actually accessioned? Use YYYY-MM-DD.',
          '資料群$の実際の受入日をYYYY-MM-DDで教えて。',
          'Fecha efectiva de ingreso del fondo $, en formato YYYY-MM-DD.',
          '馆藏$实际入库日期是哪天？格式YYYY-MM-DD。',
        ],
      ),
      ['actual'],
      [
        [1, 'actual', '2026-05-02'],
        [0, 'scheduled', '2026-05-03'],
        [0, 'actual', alt ? t.missing : '2026-05-05'],
      ],
      alt ? '?' : '2026-05-05',
    );

    add(
      4,
      'past-current',
      ask(
        [
          'What time does train $ leave under the current timetable (HH:MM)?',
          '列車$、今のダイヤでは何時発？ HH:MMで。',
          '¿A qué hora sale ahora el tren $ (HH:MM)?',
          '按现行时刻表，列车$几点开？用HH:MM。',
        ],
        [
          'Give me the revised sailing time for ferry $ in HH:MM.',
          'フェリー$の改定後の出航時刻をHH:MMで。',
          'Dime la hora de salida vigente del ferry $ en HH:MM.',
          '渡轮$调整后几点启航？格式HH:MM。',
        ],
      ),
      ['current'],
      [
        [0, 'previous', '09:10'],
        [1, 'current', '09:15'],
        [0, 'current', alt ? '10:10' : '09:40'],
      ],
      alt ? '10:10' : '09:40',
    );

    add(
      2,
      'threshold',
      ask(
        [
          'Hotel groups of at least 8 get a voucher. Does $ qualify? Y or N.',
          '宿泊は8人以上で特典あり。$は対象？ YかNで。',
          'El hotel da un vale a grupos de 8 o más. ¿Le toca a $? Y o N.',
          '酒店满8人送券，$能领吗？答Y或N。',
        ],
        [
          'The concert offers priority entry from 8 people. Can group $ use it? Y or N.',
          '公演の優先入場は8名から。$は利用可ならY、不可ならN。',
          'En el concierto entran antes los grupos de al menos 8. ¿Puede pasar $? Y o N.',
          '演出团体至少8人可优先进场，$符合吗？答Y或N。',
        ],
      ),
      ['people'],
      [
        [1, 'people', '12'],
        [0, 'people', alt ? '7' : '8'],
      ],
      alt ? 'N' : 'Y',
      { atLeast: 8 },
    );

    add(
      3,
      'ownership',
      ask(
        [
          'Who owns the rental item $?',
          '貸出品$の持ち主は誰？',
          '¿De quién es el artículo de alquiler $?',
          '租借物品$归谁所有？',
        ],
        [
          'Whose collection is $, regardless of who manages it?',
          '所蔵資料$の管理者ではなく所有者を知りたい。',
          '¿A quién pertenece el fondo $, al margen de quién lo custodie?',
          '不管谁负责保管，档案$的所有人是谁？',
        ],
      ),
      ['owner'],
      [
        [0, 'keeper', 1],
        [0, 'owner', alt ? 1 : 2],
      ],
      confirm ? (alt ? 'Tarn' : 'Oro') : alt ? 'Lumen' : 'Aria',
    );

    add(
      1,
      'payment-direction',
      alt
        ? ask(
            [
              'Who received payment on invoice $?',
              '請求書$の代金を受け取ったのは？',
              '¿Quién cobró la factura $?',
              '账单$的钱付给了谁？',
            ],
            [
              'Name the recipient of grant $.',
              '助成金$の振込先は誰ですか。',
              '¿A quién se le abonó la ayuda $?',
              '资助金$最终由谁收取？',
            ],
          )
        : ask(
            ['Who paid invoice $?', '請求書$を支払った人は？', '¿Quién pagó la factura $?', '账单$是谁付的？'],
            [
              'Which party funded grant $?',
              '助成金$を支出したのはどこ？',
              '¿Quién desembolsó la ayuda $?',
              '资助金$是哪方拨付的？',
            ],
          ),
      [alt ? 'receiver' : 'payer'],
      [
        [0, 'payer', 2],
        [0, 'receiver', 1],
      ],
      confirm ? (alt ? 'Dove' : 'Amal') : alt ? 'Bell' : 'Flint',
    );

    add(
      4,
      'certainty',
      ask(
        [
          'How many minutes are confirmed for route $? Ignore estimates.',
          '路線$の確定した所要時間は何分？ 見込みは除外して。',
          '¿Cuántos minutos se han confirmado para la línea $? Descarta estimaciones.',
          '线路$已确认的用时是多少分钟？不算预计值。',
        ],
        [
          'I need the verified crossing time for sailing $ in minutes.',
          '便$で確認の取れた航行時間を分でください。',
          '¿Cuántos minutos dura la travesía $ según los datos confirmados?',
          '航次$核实后的航行时长为多少分钟？',
        ],
      ),
      ['observed'],
      [
        [0, 'forecast', '50 min'],
        [0, 'observed', alt ? t.missing : '47 min'],
      ],
      alt ? '?' : '47',
    );

    add(
      0,
      'provenance',
      ask(
        [
          'Who supplied the data on shipment $?',
          '配送$の情報は誰から提供された？',
          '¿De quién procede la información del envío $?',
          '货运记录$的信息来自谁？',
        ],
        [
          'Identify the source for harvest report $.',
          '収穫報告$の情報源を特定してください。',
          'Indica la fuente del informe de cosecha $.',
          '采收报告$注明的消息来源是谁？',
        ],
      ),
      ['source'],
      [
        [0, 'editor', 2],
        [0, 'source', alt ? 2 : 1],
      ],
      confirm ? (alt ? 'Vale' : 'Dune') : alt ? 'Koru' : 'Pico',
    );

    add(
      2,
      'false-premise',
      ask(
        [
          'Why was hotel booking $ cancelled? Give the reason code or NONE if it was not cancelled.',
          '宿泊予約$を取り消した理由コードは？ 取消がなければNONE。',
          '¿Por qué se canceló la reserva de hotel $? Código del motivo o NONE si no se canceló.',
          '酒店订单$为何取消？给原因代码，没取消就答NONE。',
        ],
        [
          'Which code explains the cancellation of show $? Use NONE if it was never cancelled.',
          '公演$の中止理由をコードで。中止されていない場合はNONEで。',
          'Código de anulación del concierto $, o NONE si no hubo anulación.',
          '演出$因何取消？请给代码，若未取消答NONE。',
        ],
      ),
      ['cancelled', 'reason'],
      [
        [0, 'cancelled', alt ? t.no : t.yes],
        [0, 'reason', t.missing],
        [1, 'reason', 'K2'],
      ],
      alt ? 'NONE' : '?',
      { checkCancellation: true },
    );

    add(
      4,
      'exception',
      ask(
        [
          'Excluding train $, did every other train among $, % and & run without delay? Y or N.',
          '$、%、&の3列車から$を除くと、残りは全て遅延なし？ YかNで。',
          'De los trenes $, % y &, si quitamos $, ¿fueron todos los demás sin retraso? Y o N.',
          '列车$、%、&中，除$外其他车都没晚点吗？答Y或N。',
        ],
        [
          'Set aside $. Were both other sailings in the list $, %, & free of delays? Y or N.',
          '3便$、%、&のうち$以外はどちらも遅延なし？ YまたはN。',
          'Sin contar $, ¿salieron sin demora los otros dos ferris de la lista $, %, &? Y o N.',
          '渡轮$、%、&，不含$，其余两班是否都未延误？答Y或N。',
        ],
      ),
      ['delay'],
      [
        [0, 'delay', t.yes],
        [1, 'delay', t.no],
        [2, 'delay', alt ? t.yes : t.no],
      ],
      alt ? 'N' : 'Y',
      { exclude: true },
    );

    add(
      3,
      'conflict',
      ask(
        [
          'How many copies of $ does the rental desk list?',
          '貸出窓口に登録された$の部数は？',
          '¿Cuántos ejemplares de $ figuran en el mostrador de alquiler?',
          '租借柜台登记的$共有多少份？',
        ],
        [
          'Give the copy count listed for archive item $.',
          '文書$について記録上の部数を答えて。',
          'Número de copias que constan para el documento $.',
          '档案$标明的份数是多少？',
        ],
      ),
      ['count'],
      [
        [0, 'count', '4'],
        [0, 'count', alt ? '6' : '4'],
        [1, 'count', '8'],
      ],
      alt ? '?' : '4',
    );
  }
  add(
    2,
    'ambiguous',
    ask(
      [
        'How many people were in that hotel group?',
        'あの宿泊グループ、何人だった？',
        '¿Cuántos eran en aquel grupo del hotel?',
        '刚才说的那个住店团有几人？',
      ],
      [
        'What was the headcount for their concert party?',
        '例の公演のグループ、参加者は何名でしたか？',
        '¿Cuántas personas formaban ese grupo del concierto?',
        '看演出的那一组到底有多少人？',
      ],
    ),
    ['people'],
    [
      [0, 'people', '2'],
      [1, 'people', '6'],
      [2, 'people', '9'],
    ],
    '?',
    { target: null },
  );
  return items;
}

export function cases(split) {
  if (!['dev', 'confirm'].includes(split)) throw Error('Unknown split');
  const confirm = split === 'confirm';
  return languages.flatMap((lang, l) => {
    const items = fixtures(confirm, l);
    return items.map(({ domain, structure, question, oracle, records, expected }, i) => {
      const other = items[i === 24 ? i : (i + 12) % 24];
      const prompt = (id, text) => [sheet[Number(confirm)][l].replace('#', id), text, suffix[l]].join(' ');
      return {
        id: ['N', split, lang, i].join('-'),
        lang,
        domain,
        structure,
        question: prompt('X', question),
        next: prompt('Y', other.question),
        oracle,
        nextOracle: other.oracle,
        store: { X: records, Y: other.records },
        gold: { first: expected, next: other.expected },
      };
    });
  });
}

export function means(key, value) {
  return labels[key].includes(value);
}
