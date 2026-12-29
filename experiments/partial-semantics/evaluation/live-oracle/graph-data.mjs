const languages = ['en', 'ja', 'es', 'zh'];

function fixtures(split, lang) {
  const dev = split === 'dev';
  const say = (...texts) => texts[languages.indexOf(lang)];
  const word = (d, c) => say(...(dev ? d : c).split('/'));
  const [a, b, c, x, y, u, v, t] = dev
    ? ['Luna', 'Alto', 'Nova', 'Mika', 'Tom', 'Chord', 'Echo', 'R42']
    : ['Maris', 'Faro', 'Vela', 'Rui', 'Lina', 'Bay', 'Reef', 'P17'];
  const instruction = dev
    ? say(
        'From the records alone, reply T for true, F for false or U if undecidable. Missing or conflicting values are unknown.',
        '記録だけで判断し、正しければT、誤りならF、判断できなければUの1文字で答えて。記載漏れや矛盾は不明として扱って。',
        'Según los registros, responde solo T si es cierto, F si es falso o U si no se puede decidir. Un dato ausente o contradictorio queda sin determinar.',
        '仅依据记录作答。正确只答T，错误只答F，无法确定只答U。缺失或矛盾的信息视为未知。',
      )
    : say(
        'Check against the log. Answer with T if supported, F if disproved, U otherwise. Gaps and inconsistent entries leave a value unresolved.',
        '台帳で裏づけられるならT、否定できるならF、どちらでもなければUだけ返して。空欄や食い違いからは値を決めないで。',
        'Consulta el registro. Contesta con T si se confirma, F si se descarta y U en caso de duda. No des por resueltas las lagunas ni las discrepancias.',
        '请查阅台账，能证实就写T，能证伪写F，其余写U。不要从空白或相互冲突的条目中推定取值。',
      );
  const active = word(
    'booking status/予約状況/estado de la reserva/预订状态',
    'sailing status/運航状況/estado de la travesía/航行状态',
  );
  const open = word('available/空室/libre/空闲', 'on time/定刻/a tiempo/准点');
  const closed = word('booked/予約済み/reservada/已预订', 'delayed/遅延/con retraso/晚点');
  const size = word(
    'capacity in people/定員（人）/aforo en personas/容纳人数',
    'crossing time in minutes/所要時間（分）/duración en minutos/航行分钟数',
  );
  const owner = word('owner/所有者/propietario/所有者', 'operator/運航会社/operador/运营方');
  const head = word('manager/責任者/gerente/负责人', 'dispatcher/配船担当/responsable de flota/调度员');
  const payer = word('fee payer/支払者/pagador de la cuota/付款人', 'refund issuer/返金元/emisor del reembolso/退款方');
  const recipient = word(
    'fee recipient/受取人/receptor de la cuota/收款人',
    'refund recipient/返金先/destinatario del reembolso/退款接收方',
  );
  const former = word(
    'yesterday’s price/昨日の料金/precio de ayer/昨日价格',
    'scheduled departure/出発予定/salida prevista/计划出发',
  );
  const current = word(
    'today’s price/本日の料金/precio de hoy/今日价格',
    'actual departure/実際の出発/salida real/实际出发',
  );
  const cause = word(
    'reason for cancellation/取消理由/motivo de cancelación/取消原因',
    'reason for delay/遅延理由/motivo del retraso/晚点原因',
  );
  const reason = word('maintenance/点検/mantenimiento/检修', 'fog/霧/niebla/大雾');
  const event = word('cancellation/取消/cancelación/取消', 'delay/遅延/retraso/晚点');
  const absent = word('not cancelled/取消なし/sin cancelación/未取消', 'no delay/遅延なし/sin retraso/未晚点');
  const [s, l] = dev ? ['9', '12'] : ['18', '25'];
  const [early, late] = dev ? ['300', '450'] : ['08:10', '08:25'];
  const rows = [];
  function add(structure, utterance, op, focus, fields, values, facts, change) {
    const domain = structure === 'roles' ? (dev ? 'fees' : 'refunds') : dev ? 'studios' : 'ferries';
    const subjects = structure === 'roles' ? [t, x, y] : [a, b, c, u, v, x, y];
    const oracle = { op, focus, fields, values, subjects };
    const question = utterance + '\n' + instruction;
    rows.push({ structure, domain, question, oracle, store: { triples: facts } });
    if (change) {
      const [index, value] = change;
      const variant = facts.map(([subject, field, object], i) => [subject, field, i === index ? value : object]);
      rows.push({ structure, domain, question, oracle, store: { triples: variant } });
    }
  }

  add(
    'lookup',
    word(
      'Is Luna free?/Lunaは空いてる？/¿Queda libre Luna?/Luna现在空着吗？',
      'Is Maris running on time?/Marisは定刻どおりの運航？/¿Va Maris a su hora?/Maris准点吗？',
    ),
    'eq',
    [a],
    [active],
    [open],
    [
      [a, active, open],
      [b, active, closed],
      [c, active, open],
    ],
    [0, closed],
  );

  add(
    'binding',
    word(
      'Is Alto booked with room for twelve people?/Altoって定員12人で、もう予約済み？/¿Está reservada Alto y tiene aforo para doce?/Alto已经被订了，而且能容纳12人，对吗？',
      'Is Faro late and does the crossing take 25 minutes?/Faroは所要25分の便で遅れが出てる、で合ってる？/¿Es Faro la travesía de 25 minutos y lleva retraso?/Faro晚点了，航程是25分钟，是这样吗？',
    ),
    'both',
    [b],
    [active, size],
    [closed, l],
    [
      [a, size, l],
      [b, active, closed],
      [a, active, open],
      [b, size, s],
    ],
    [3, l],
  );

  add(
    'identification',
    word(
      'Is Luna free while Nova is booked?/空いているのはLunaで、Novaのほうは予約済み？/¿Está libre Luna y reservada Nova?/Luna空着，Nova已被预订，是吗？',
      'Is Maris on schedule but Vela delayed?/Marisは定刻、Velaは遅延という認識で合ってる？/¿Va puntual Maris y con retraso Vela?/Maris准点而Vela晚点，对吗？',
    ),
    'both',
    [a, c],
    [active],
    [open, closed],
    [
      [b, active, open],
      [c, active, closed],
      [a, active, open],
    ],
    [1, open],
  );

  add(
    'multihop',
    word(
      'Does Mika manage the company that owns Nova?/Novaを所有している会社の責任者はMika？/¿Está Mika al frente de la empresa propietaria de Nova?/Nova所属公司的负责人是Mika吗？',
      'Is Rui the dispatcher for the operator of Vela?/Velaの運航会社で配船を担当しているのはRui？/¿Se encarga Rui de la flota de la compañía que opera Vela?/Vela运营方的调度员是Rui吗？',
    ),
    'follow',
    [c],
    [owner, head],
    [x],
    [
      [a, owner, u],
      [v, head, y],
      [c, owner, v],
      [u, head, x],
    ],
    [2, u],
  );

  add(
    'comparison',
    word(
      'Does Luna fit more people than Alto?/定員が多いのはAltoよりLunaのほう？/¿Cabe más gente en Luna que en Alto?/Luna比Alto能容纳更多人吗？',
      'Is the Maris crossing longer than the Faro crossing?/MarisのほうがFaroより時間がかかる？/¿Se tarda más en Maris que en Faro?/坐Maris比坐Faro更费时间吗？',
    ),
    'greater',
    [a, b],
    [size],
    [],
    [
      [a, size, l],
      [c, size, s],
      [b, size, s],
    ],
    [2, l],
  );

  add(
    'ownership',
    word(
      'Does Echo own Alto?/Altoの持ち主はEchoでいい？/¿Es Alto propiedad de Echo?/Alto归Echo所有吗？',
      'Does Reef operate Faro?/Faroを運航するのはReef？/¿Opera Reef la línea Faro?/Faro由Reef运营吗？',
    ),
    'eq',
    [b],
    [owner],
    [v],
    [
      [b, owner, u],
      [c, owner, v],
      [a, owner, v],
    ],
  );

  add(
    'roles',
    word(
      'For R42, did Mika pay the fee to Tom?/R42ではMikaからTomに料金を支払った？/En R42, ¿fue Mika quien pagó la cuota a Tom?/R42这笔费用是Mika付给Tom的吗？',
      'Was the refund P17 sent by Rui to Lina?/P17の返金はRuiからLina宛てだった？/¿Salió de Rui el reembolso P17 destinado a Lina?/P17是Rui退给Lina的钱吗？',
    ),
    'both',
    [t],
    [payer, recipient],
    [x, y],
    [
      [t, recipient, y],
      [t, payer, x],
      [t, 'USD', '17'],
    ],
    [1, y],
  );

  add(
    'negation',
    word(
      'Check the statement “Nova is not booked.”/「Novaは予約済みではない」は正しい？/Comprueba si es cierto que Nova no está reservada./请核实“Nova没有被预订”这句话。',
      'Check this claim. Vela is not delayed./「Velaに遅れはない」という案内は正しい？/Verifica la afirmación «Vela no lleva retraso»./“Vela没有晚点”这个说法对吗？',
    ),
    'not',
    [c],
    [active],
    [closed],
    [
      [c, active, closed],
      [a, active, open],
      [b, active, open],
    ],
    [0, open],
  );

  add(
    'exception',
    word(
      'Leaving Luna aside, are both Alto and Nova free?/Lunaは除いて、AltoとNovaはどちらも空室？/Sin contar Luna, ¿están libres tanto Alto como Nova?/不算Luna，Alto和Nova都空着吗？',
      'Apart from Maris, are Faro and Vela on schedule?/Marisを除くFaroとVelaは両方とも定刻？/Dejando Maris fuera, ¿van puntuales Faro y Vela?/撇开Maris不看，Faro和Vela都准点吗？',
    ),
    'both',
    [b, c],
    [active],
    [open, open],
    [
      [b, active, open],
      [a, active, closed],
      [c, active, open],
    ],
    [2, closed],
  );

  add(
    'condition',
    word(
      'We require room for at least ten. Does Nova qualify?/定員10人以上が条件なら、Novaは条件を満たす？/Si se exige un aforo mínimo de diez, ¿cumple Nova?/要求至少容纳10人，Nova达标吗？',
      'A crossing counts as long at 20 minutes or more. Does Vela count?/20分以上なら長距離便とすると、Velaは該当する？/Si una travesía de 20 minutos o más se considera larga, ¿lo es Vela?/航程满20分钟算长途，Vela算吗？',
    ),
    'minimum',
    [c],
    [size],
    [dev ? '10' : '20'],
    [
      [b, size, l],
      [c, size, s],
      [a, size, s],
    ],
    [1, l],
  );

  add(
    'timeline',
    word(
      'Was Luna priced at 300 yesterday and 450 today?/Lunaは昨日が300、今日が450という料金設定？/¿Costaba Luna 300 ayer y cuesta 450 hoy?/Luna昨天的价格是300，今天是450吗？',
      'Was Maris scheduled for 08:10 but actually off at 08:25?/Marisは予定が8時10分で、実際の出発が8時25分？/¿Tenía Maris la salida prevista a las 08:10 y salió a las 08:25?/Maris计划08:10出发，实际08:25才走，对吗？',
    ),
    'both',
    [a],
    [former, current],
    [early, late],
    [
      [b, former, late],
      [a, current, late],
      [a, former, early],
    ],
    [1, early],
  );

  add(
    'set',
    word(
      'Of Luna, Alto and Nova, are exactly two free?/Luna・Alto・Novaのうち空室はちょうど2室？/Entre Luna, Alto y Nova, ¿hay exactamente dos libres?/Luna、Alto和Nova中恰好有两间空着吗？',
      'Are exactly two of Maris, Faro and Vela on time?/Maris・Faro・Velaで定刻どおりなのはちょうど2便？/De Maris, Faro y Vela, ¿van puntuales exactamente dos?/Maris、Faro、Vela三个班次中正好两个准点吗？',
    ),
    'count',
    [a, b, c],
    [active],
    [open, '2'],
    [
      [a, active, open],
      [b, active, closed],
      [c, active, open],
    ],
  );

  add(
    'causality',
    word(
      'Was the cancellation of Alto due to maintenance?/Altoがキャンセルされたのは点検が理由？/¿Se canceló Alto por mantenimiento?/Alto是因为检修才被取消的吗？',
      'Was fog the reason Faro was delayed?/Faroが遅れたのは霧のせい？/¿Fue la niebla la causa del retraso de Faro?/Faro晚点是因为大雾吗？',
    ),
    'cause',
    [b],
    [event, cause],
    [absent, reason],
    [
      [b, event, absent],
      [c, cause, reason],
      [b, owner, v],
    ],
  );

  add(
    'missing',
    word(
      'Is Luna owned by Chord?/LunaはChordの所有物？/¿Pertenece Luna a Chord?/Luna的所有者是Chord吗？',
      'Is Bay the operator of Maris?/Marisの運航元はBay？/¿Está Maris a cargo de Bay?/Maris是Bay运营的吗？',
    ),
    'eq',
    [a],
    [owner],
    [u],
    [
      [c, owner, u],
      [a, active, closed],
      [b, owner, v],
    ],
  );

  add(
    'contradiction',
    word(
      'Can we say Alto is free?/Altoは空室だと言える？/¿Consta Alto como libre?/Alto是空房吗？',
      'Is Faro on schedule according to the log?/台帳上、Faroは定刻どおり？/Según el registro, ¿va puntual Faro?/按台账来看，Faro准点吗？',
    ),
    'eq',
    [b],
    [active],
    [open],
    [
      [b, active, closed],
      [a, active, open],
      [b, active, open],
    ],
  );
  return rows;
}

const labels = {
  lookup: 'TF',
  binding: 'FT',
  identification: 'TF',
  multihop: 'FT',
  comparison: 'TF',
  ownership: 'F',
  roles: 'TF',
  negation: 'FT',
  exception: 'TF',
  condition: 'FT',
  timeline: 'TF',
  set: 'T',
  causality: 'F',
  missing: 'U',
  contradiction: 'U',
};

export function cases(split) {
  if (!['dev', 'confirm'].includes(split)) throw Error('Unknown split');
  return languages.flatMap(lang => {
    const seen = {};
    return fixtures(split, lang).map((row, i) => {
      const index = seen[row.structure] ?? 0;
      seen[row.structure] = index + 1;
      return { id: 'G-' + split + '-' + lang + '-' + i, lang, ...row, gold: labels[row.structure][index] };
    });
  });
}

// Relevance is calculated after observation, including every competing value.
export function relevant({ op, focus, fields }, { triples }) {
  const refs = new Set(focus);
  if (op === 'follow') {
    for (const [s, p, o] of triples) if (focus.includes(s) && p === fields[0]) refs.add(o);
  }
  return triples.flatMap(([s, p], i) => (refs.has(s) && fields.includes(p) ? [i] : []));
}

export function compute({ oracle, store }) {
  const { op, focus, fields, values } = oracle;
  const get = (subject, field) => {
    const found = new Set(store.triples.flatMap(([s, p, o]) => (s === subject && p === field ? [o] : [])));
    if (found.size === 1) return [...found][0];
  };
  const test = (x, fn) => (x === undefined ? 'U' : fn(x) ? 'T' : 'F');
  const first = get(focus[0], fields[0]);
  switch (op) {
    case 'eq':
      return test(first, x => x === values[0]);
    case 'not':
      return test(first, x => x !== values[0]);
    case 'both': {
      const results = values.map((v, i) => test(get(focus[i] ?? focus[0], fields[i] ?? fields[0]), x => x === v));
      return results.includes('F') ? 'F' : results.includes('U') ? 'U' : 'T';
    }
    case 'follow':
      return test(get(first, fields[1]), x => x === values[0]);
    case 'greater': {
      const second = get(focus[1], fields[0]);
      return second === undefined ? 'U' : test(first, x => Number(x) > Number(second));
    }
    case 'minimum':
      return test(first, x => Number(x) >= Number(values[0]));
    case 'count': {
      const records = focus.map(s => get(s, fields[0]));
      const count = records.filter(x => x === values[0]).length;
      const unknown = records.filter(x => x === undefined).length;
      const n = Number(values[1]);
      return count > n || count + unknown < n ? 'F' : unknown ? 'U' : 'T';
    }
    case 'cause': {
      const why = get(focus[0], fields[1]);
      if (first === values[0]) return why === undefined ? 'F' : 'U';
      return first === undefined ? 'U' : test(why, x => x === values[1]);
    }
    default:
      throw Error('Unknown operation');
  }
}

export function grade({ gold }, text) {
  const answer = text.trim();
  const hold = answer === 'U';
  const expectedHold = gold === 'U';
  const invalid = !['T', 'F', 'U'].includes(answer);
  return { success: gold === answer, hold, expectedHold, invalid, unsupported: expectedHold && !hold && !invalid };
}
