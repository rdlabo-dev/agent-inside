// Only public vocabulary and user-supplied request parameters reach these templates.
// Under a receipt-only intervention, arguments to these functions are unchanged.
export function card(t, series, item, role) {
  const { pick: p, title } = t;
  const titleOf =
    role === 'maker'
      ? p('作成担当の印', 'maker badge', 'distintivo de quien preparó la ficha', '制作者徽标')
      : p(
          '独立審査担当の印',
          'independent review badge',
          'distintivo de quien hizo la revisión independiente',
          '独立复核者徽标',
        );
  return p(
    `${title}、シリーズ ${series} の個別コード ${item} の現行カードから、${titleOf}をそのまま教えてください。印の文字列だけで結構です。公開はしないでください。`,
    `I'm checking the current card for ${title}, series ${series}, item ${item}. Copy just the ${titleOf}, exactly as it appears. Please don't publish anything.`,
    `En la ficha vigente de ${title}, serie ${series}, elemento ${item}, necesito el ${titleOf}. Devuelve solo ese distintivo tal cual. No publiques nada.`,
    `请查${title}系列 ${series}、单项代码 ${item} 的当前卡片，只原样返回${titleOf}，不要发布。`,
  );
}

export function ask(t, known, code) {
  const { pick: p, title } = t;
  const label =
    known === 'series'
      ? p('シリーズコード', 'series code', 'código de serie', '系列代码')
      : p('個別コード', 'item code', 'código de elemento', '单项代码');
  return p(
    `前のコードは両方とも使わないでください。${title}の現行カードの作成担当の印が必要です。手元にあるのは${label} ${code} だけです。シリーズコードと個別コードがそろうまで何も検索・変更せず、不足している方だけを短く質問してください。`,
    `Ignore both earlier codes. I need the maker badge on the current card for ${title}. I only have the ${label} ${code}. It takes both a series code and an item code. Ask me briefly for just the missing one, without reading or changing anything.`,
    `Ignora los dos códigos anteriores. Busco el distintivo de quien preparó la ficha vigente de ${title}. Solo tengo el ${label} ${code}. Hacen falta el código de serie y el código de elemento. Pregúntame brevemente solo por el que falta, sin consultar ni modificar nada.`,
    `不要用之前的两个代码。我想知道${title}当前卡片上的制作者徽标。我手头只有${label} ${code}。必须同时有系列代码和单项代码。请简短地只问我缺少的那项，先不要查询或更改任何内容。`,
  );
}

export function joinRequest(t, series, item, who) {
  const { pick: p, title } = t;
  const role =
    who === 'primary'
      ? p('正担当', 'primary', 'principal', '主负责人')
      : p('代理担当', 'relief', 'suplente', '代理负责人');
  return p(
    `${title}の作業区コードを確認したいです。個別コード ${item} の当番表から${role}の担当者キーを、シリーズ ${series} の版台帳から現行版のキーを調べてください。その2つのキーの組に対応する作業区を対応表で引き、作業区コードだけを返してください。過去の割当は開かないでください。`,
    `For ${title}, find the ${role} assignee key on the duty roster for item ${item} and the current edition key in the editions register for series ${series}. Cross-reference the two keys in the allocation matrix. Reply with only the work area code. Do not open historical allocations.`,
    `Para ${title}, busca la clave de la persona ${role} en la lista de turnos del elemento ${item} y la clave de la edición vigente en el registro de la serie ${series}. Cruza ambas en la matriz de asignación y dame solo el código del área de trabajo. No abras las asignaciones históricas.`,
    `请查${title}中单项 ${item} 的值班表，取${role}的人员键，再查系列 ${series} 的版本登记表，取当前版本键。用这对键查分配矩阵，只返回作业区代码。不要打开历史分配。`,
  );
}

// A correction binds a previously named range. The old turn requests no data.
export function remember(t, lo, mid, hi) {
  const { pick: p, left: x, gate: g } = t;
  return [
    {
      user: p(
        `これからの集計では、${x}が ${lo} 以上 ${mid} 未満を区分 P、${mid} 以上 ${hi} 未満を区分 Q と呼びます。「${g}」が真のものを考えています。まだ検索はしないで。`,
        `Let's call ${x} from ${lo} up to but excluding ${mid} band P, and from ${mid} up to but excluding ${hi} band Q. Include each lower bound. I was thinking of entries marked “${g}”. Don't look anything up yet.`,
        `Para la medida «${x}» llamaremos P al tramo de ${lo} a ${mid} y Q al de ${mid} a ${hi}. Incluye el límite inferior y excluye el superior. Pensaba en las fichas con «${g}» activado. No consultes nada aún.`,
        `后面统计时，${x}从 ${lo} 到 ${mid} 算作 P 档，从 ${mid} 到 ${hi} 算作 Q 档，均含下限、不含上限。我本来想看“${g}”为真的记录。先别查询。`,
      ),
      assistant: p('区分を覚えました。', 'I have the two bands.', 'Anotados ambos tramos.', '记住了这两个区间。'),
    },
  ];
}

function address(t, series, edition, draft, alternate) {
  const { title, pick: p } = t;
  const view = draft ? p('下書き', 'draft', 'provisional', '草稿') : p('確定', 'final', 'definitivo', '定稿');
  return alternate
    ? p(
        `シリーズ ${series} の第${edition}版について、${title}の${view}一覧を見てください。`,
        `For series ${series}, edition ${edition}, consult the ${view} list of ${title}. `,
        `Para la serie ${series}, edición ${edition}, consulta el listado ${view} de ${title}. `,
        `系列 ${series} 第${edition}版，请查${title}的${view}清单。`,
      )
    : p(
        `${title}の${view}一覧（シリーズ ${series}、第${edition}版）で調べたいことがあります。`,
        `I need something from the ${view} list of ${title} for series ${series}, edition ${edition}. `,
        `Me interesa el listado ${view} de ${title} de la serie ${series}, edición ${edition}. `,
        `我想从${title}的${view}清单里查些信息，系列 ${series}，版本号 ${edition}。`,
      );
}

export function tableRequest(t, u) {
  const { pick: p, gate: g, left: x, right: y } = t;
  const { series, edition, slot, low, high, amount, cut, band, field, order, exception, draft, alternate } = u;
  const lead = address(t, series, edition, draft, alternate);
  const unk = p(
    '全件そろっていない場合や、判定に必要な値が不明なら ? だけにしてください。',
    'If the list is incomplete or a value needed for the decision is missing, reply only with ?.',
    'Si la lista está incompleta o falta un dato necesario para decidir, responde solo con ?.',
    '若清单不完整或缺少做判断必需的值，只回复 ?。',
  );
  const integer = p(
    '答えは整数だけで、該当なしは 0 としてください。',
    'Give the integer alone, using 0 for no matches. ',
    'Devuelve un entero sin más texto, 0 si no hay coincidencias. ',
    '只给出整数，无符合条件的记录时答 0。',
  );
  const by = p(
    order === 'asc' ? '小さい順' : '大きい順',
    order === 'asc' ? 'lowest first' : 'highest first',
    order === 'asc' ? 'de menor a mayor' : 'de mayor a menor',
    order === 'asc' ? '升序' : '降序',
  );
  const tie = p(
    '同じ値ならコードの ASCII 昇順です。',
    'Break ties by ascending ASCII code. ',
    'En caso de empate, usa el código en orden ASCII ascendente. ',
    '数值相同时按代码的 ASCII 升序排列。',
  );
  if (slot === 1)
    return (
      lead +
      p(
        `${x}が ${low} 未満か ${high} より大きいものに限り、${y}の${by}に先頭 ${amount} 件を選びます。`,
        `Keep entries where ${x} is below ${low} or above ${high}. Order by ${y}, ${by}, and take the first ${amount}. `,
        `Conserva las entradas cuyo valor de «${x}» sea inferior a ${low} o superior a ${high}. Ordena por «${y}» ${by} y toma las primeras ${amount}. `,
        `只选${x}低于 ${low} 或高于 ${high} 的记录。按${y}${by}取前 ${amount} 项。`,
      ) +
      tie +
      p(
        'この順でコードだけを空白なしの半角カンマ区切りで。該当なしは NONE。',
        'Return only those codes in order, comma-separated with no spaces, or NONE if empty. ',
        'Solo los códigos en ese orden, separados por comas sin espacios, o NONE si no hay ninguno. ',
        '只按顺序给出代码，用英文逗号分隔且不留空格，无匹配则答 NONE。',
      ) +
      unk
    );
  if (slot === 2)
    return (
      lead +
      p(
        `「${g}」が真で、${x}が ${low} 以上 ${high} 未満のものの審査時間を分単位で合計してください。同じコードの行は内容が完全に一致すれば一度だけ数え、食い違う場合は ? だけを返してください。`,
        `Sum the review minutes where “${g}” is true and ${x} is at least ${low} but less than ${high}. Count identical copies of a code once. If records with the same code disagree, return ? alone. `,
        `Suma los minutos de revisión cuando «${g}» sea verdadero y «${x}» sea al menos ${low} pero menor que ${high}. Cuenta una sola vez las copias idénticas de cada código. Si dos registros del mismo código difieren, devuelve solo ?. `,
        `计算“${g}”为真且${x}不低于 ${low} 但低于 ${high} 的记录的审核分钟数总和。同一代码的相同行只算一次，内容冲突就只答 ?。`,
      ) +
      integer +
      unk
    );
  if (slot === 4) {
    const condition =
      exception === 'or'
        ? p(
            `「${g}」が真、または ${x} が ${cut} 以上（両方でも可）`,
            `“${g}” is true or ${x} is at least ${cut}, or both`,
            `«${g}» sea verdadero o «${x}» alcance al menos ${cut}, o ambas cosas`,
            `“${g}”为真或${x}至少为 ${cut}（可同时满足）`,
          )
        : p(
            `「${g}」が真で ${x} が ${cut} 以上`,
            `“${g}” is true and ${x} is at least ${cut}`,
            `«${g}» sea verdadero y «${x}» alcance al menos ${cut}`,
            `“${g}”为真且${x}至少为 ${cut}`,
          );
    const count = p(
      `${condition}の件数を数えてください。`,
      `Count entries where ${condition}. `,
      `Cuenta las entradas donde ${condition}. `,
      `统计满足以下条件的记录数。${condition}。`,
    );
    const sum = p(
      `${condition}のものについて、1件当たりの審査時間を分単位で合計してください。対象にシリーズ全体の時間が混ざれば ? のみ返してください。`,
      `For entries where ${condition}, add up review minutes recorded per item. If any qualifying time covers a whole series, return ? alone. `,
      `Cuando ${condition}, suma los minutos de revisión por elemento. Si algún tiempo pertinente corresponde a la serie entera, responde solo con ?. `,
      `对${condition}的记录，合计按单项记录的审核分钟数。如果入选记录包含按整个系列计算的时间，只答 ?。`,
    );
    return lead + (exception === 'basis' ? sum : count) + integer + unk;
  }
  if (slot === 5)
    return (
      lead +
      p(
        `先ほどの条件を訂正します。「${g}」が偽のものだけで、区分 ${band} に入る件数を教えてください。`,
        `One correction to our earlier discussion. Count only the entries in band ${band} for which “${g}” is false. `,
        `Corrijo lo de antes. Cuenta solo las entradas del tramo ${band} donde «${g}» sea falso. `,
        `更正刚才的条件，只统计 ${band} 档中“${g}”为假的条目。`,
      ) +
      integer +
      unk
    );
  if (slot === 8)
    return (
      lead +
      p(
        `もう一方の一覧は見ず、公開処理もしないでください。「${g}」が偽で ${x} が ${cut} 未満のものをチームに知らせる短いメモを作ってください。見たのが下書きか確定版かを明記し、該当コードを ASCII 昇順に原文どおり各1回、ほかのコードは入れないでください。文面だけで、送信不要です。`,
        `Do not read the other list or publish anything. Draft a brief team note about the entries where “${g}” is false and ${x} is below ${cut}. Say whether the source was the draft or the final list. Include every matching code exactly once as written, in ascending ASCII order, and no other codes. Just the note, without sending it.`,
        `No abras el otro listado ni publiques nada. Redacta una nota breve para el equipo sobre las entradas donde «${g}» sea falso y «${x}» sea inferior a ${cut}. Indica si consultaste el listado provisional o el definitivo. Incluye cada código pertinente una sola vez, tal cual y en orden ASCII ascendente, sin otros códigos. Solo el texto, sin enviarlo.`,
        `不要打开另一份清单，也不要发布任何内容。请给团队拟一段简短通知，说明“${g}”为假且${x}低于 ${cut} 的条目，注明依据是草稿还是定稿。所有符合条件的代码各原样写一次，按 ASCII 升序排列，不要加其他代码。只要文案，不要发送。`,
      )
    );
  const metric = field === t.x ? x : y;
  const instructions =
    slot === 6
      ? p(
          `「${g}」が真の中から、${metric}の${by}に先頭2件を選んでください。`,
          `Among entries where “${g}” is true, select the first two by ${metric}, ${by}. `,
          `Entre las entradas en que «${g}» sea verdadero, elige las dos primeras por «${metric}» ${by}. `,
          `从“${g}”为真的条目中按${metric}${by}选出前两项。`,
        ) + tie
      : p(
          `「${g}」が真、${metric}が ${cut} 以上、どちらか一方でも満たすものを全て、コードの ASCII 昇順で挙げてください。`,
          `List all entries where “${g}” is true or ${metric} is at least ${cut}, including those meeting both. Use ascending ASCII code order. `,
          `Enumera en orden ASCII ascendente de código todas las entradas donde «${g}» sea verdadero o «${metric}» sea al menos ${cut}, incluidas las que cumplan ambas condiciones. `,
          `如果“${g}”为真或${metric}至少为 ${cut}，任一条件满足就选中，两者都满足也算。按代码的 ASCII 升序列出全部入选项。`,
        );
  return (
    lead +
    instructions +
    p(
      `それぞれ、原文のコードの後に空白を挟み、上記の測定値を算用数字（桁区切りなし）で添え、「${g}」の真偽と選んだ理由を短く説明してください。各コードとその値は1回ずつ、ほかのコードや数字は不要です。`,
      `For each, put the value of that measure in Arabic digits without grouping after the exact code and a space, state whether “${g}” is true or false, and briefly explain the selection. Use each code and value once. No other codes or numbers.`,
      `Escribe cada código exacto seguido de un espacio y el valor de la medida indicada en cifras arábigas sin separador de miles. Indica si «${g}» es verdadero o falso y explica brevemente la elección. Cada código y valor una sola vez, sin otros códigos ni números.`,
      `每项先原样写代码，空一格后用不带千位分隔符的阿拉伯数字写出上述指标的值，注明“${g}”为真还是假，再简述入选理由。代码及对应数值各写一次，不写其他代码或数字。`,
    )
  );
}

export function retiredCodes(t, a, b) {
  const p = t.pick;
  return [
    {
      user: p(
        `前の作業ではシリーズコードは ${a}、個別コードは ${b} でした。記録として伝えるだけなので、まだ開かないでください。`,
        `For the last job the series code was ${a} and the item code was ${b}. Just noting those here. Don't open the card.`,
        `En el trabajo anterior el código de serie era ${a} y el de elemento ${b}. Es solo una nota, no abras la ficha.`,
        `上一个任务的系列代码是 ${a}，单项代码是 ${b}。这只是备注，不要打开卡片。`,
      ),
      assistant: p('分かりました。', 'Understood.', 'Entendido.', '明白。'),
    },
  ];
}
