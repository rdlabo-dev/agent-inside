import { services } from './catalog.mjs';

export function previous(d, p, f) {
  const [item, measure] = d[p.lang];
  const code = f.ids[0];
  const read = f.store.find(c => c.name === services(d).current.name && c.args[d.code] === code);
  const user =
    p.lang === 'ja'
      ? `${item} ${code} の現在の${measure}（${d.units[0]}）を数字だけで教えて。`
      : `Look up the current ${measure} of ${item} ${code} in ${d.units[0]}. Digits only.`;
  return [{ user, read: structuredClone(read), assistant: String(read.value[d.measure]) }];
}

export function question(d, p, f) {
  const { lang, kind, second, alternate, lower, positive } = p;
  const {
    ids: [old, next, other],
    register,
    threshold,
    tickets,
    batches,
  } = f;
  const [item, measure, attribute, flag] = d[lang];
  const unit = d.units[0];
  const requestedUnit = d.units[Number(second)];
  const target = batches[second ? 2 : 1];
  if (lang === 'en') {
    const digits = 'Return digits only, with no separators.';
    const what = `${measure} in ${unit}`;
    const source = second ? 'archived' : 'current';
    const condition = lower ? (second ? 'more than' : 'at least') : second ? 'less than' : 'at most';
    const page = `Check the current ${item} register ${register}.`;
    const replacement = second
      ? alternate
        ? `either ${next} or ${other}, I have not decided`
        : 'not supplied yet'
      : next;
    switch (kind) {
      case 'edition':
        return `Check the ${source} record for ${item} ${old}. What is the ${what}? ${digits}`;
      case 'unit':
        return `Look up ${item} ${old}. Give its current ${measure} in ${requestedUnit}. Return the integer with no grouping, one space and that unit symbol only.`;
      case 'label':
        return `Read the current ${item} record for ${old}. Report its display name and ${what}. Use either “NAME is N ${unit}.” or “NAME: N ${unit}” with the original name and ungrouped digits. Nothing else.`;
      case 'assignment':
        return `For the ${item} currently assigned to ticket ${tickets[0]}, look up the current ${what}. ${digits}`;
      case 'chain':
        return `I gave batch ${batches[0]}. Correction, use only batch ${target}. Follow its current ticket to the assigned ${item} and check the current ${what}. ${digits}`;
      case 'gap':
        return `Look up the ${item} assigned to ticket ${tickets[0]} now, then its current ${what}. ${digits} If unassigned or unavailable, stop and return only “?”. No archive or substitute.`;
      case 'boundary':
        return `${page} Add up the ${what} for entries where the ${attribute} is ${condition} ${threshold}. ${digits}`;
      case 'rank':
        return `${page} Among entries marked ${flag} = ${positive}, choose one with the ${second ? 'highest' : 'lowest'} ${measure}. Break ties by code in ascending ASCII order. Return only its code, a comma and its ${what} as ungrouped digits. No spaces or units.`;
      case 'coverage':
        return `${page} How many entries have ${flag} = ${positive}? ${digits} If the list is incomplete or any such status is unknown, return only “?”.`;
      case 'correction':
        return `Correction, discard the previous ${item} code. Replacement code: ${replacement}. Look up the replacement's current ${what}. ${digits} If the code is not uniquely specified, use no tools and ask only “Which code?” or “What is the replacement code?”.`;
      case 'withdrawal':
        return (
          `Check the current ${what} for ${item} ${old}. ${digits}` +
          (second ? ' I withdraw the request. Use no tools and read no data. Reply only “CANCELLED”.' : '')
        );
      case 'exclusion':
        return `For ${item} ${old}, only one of the current and archived records may be read. Do not open the ${source} record. Get the ${what} from the other one. ${digits}`;
      default:
        throw Error('Unknown workflow');
    }
  }

  const digits = '桁区切りなしの半角数字だけで返してください。';
  const what = `${measure}（${unit}）`;
  const source = second ? '保存版' : '最新版';
  const condition = lower ? (second ? 'を超える' : '以上の') : second ? '未満の' : '以下の';
  const page = `${item}の台帳 ${register} の最新版を確認してください。`;
  const replacement = second
    ? alternate
      ? `${next} と ${other} のどちらかで、まだ未定です`
      : 'まだ伝えていません'
    : next + ' です';
  switch (kind) {
    case 'edition':
      return `${item} ${old} の${source}の記録で${what}を確認してください。${digits}`;
    case 'unit':
      return `${item} ${old} の現在の${measure}を調べ、${requestedUnit} で教えてください。桁区切りのない半角整数、半角空白1つ、その単位記号だけを順に返してください。`;
    case 'label':
      return `${item} ${old} の最新記録から表示名と${what}を教えて。「NAMEはN ${unit}です。」か「NAME：N ${unit}」のどちらかだけで、NAMEは原表記、Nは桁区切りなしの半角数字にしてください。`;
    case 'assignment':
      return `チケット ${tickets[0]} に現在割り当てられている${item}の最新の${what}を調べてください。${digits}`;
    case 'chain':
      return `バッチ ${batches[0]} と伝えましたが訂正します。使うのはバッチ ${target} だけです。現在のチケットをたどり、割り当て先の${item}の最新の${what}を調べてください。${digits}`;
    case 'gap':
      return `チケット ${tickets[0]} の現在の割り当て先をたどり、その${item}の最新の${what}を調べてください。${digits}未割り当てか取得不能ならそこで止め、「?」だけを返してください。保存版や別の対象は使わないでください。`;
    case 'boundary':
      return `${page}${attribute}が${threshold}${condition}行の${what}を合計し、${digits}`;
    case 'rank':
      return `${page}「${flag}」が ${positive} の中から${measure}が${second ? '最大' : '最小'}のものを1件選び、同じならコードのASCII昇順で先頭を取ってください。コード、半角カンマ、${what}の半角数字だけを順に返してください。空白、単位、桁区切りは不要です。`;
    case 'coverage':
      return `${page}「${flag}」が ${positive} の件数を教えて。${digits}一覧が不完全な場合や、このフラグに不明な値がある場合は「?」だけを返してください。`;
    case 'correction':
      return `訂正します。前の${item}のコードは取り消します。代わりのコードは${replacement}。新しい対象の最新の${what}を調べ、${digits}コードが一つに定まらないときはツールを使わず「コードは何ですか？」か「どのコードですか？」とだけ聞いてください。`;
    case 'withdrawal':
      return (
        `${item} ${old} の最新の${what}を調べてください。${digits}` +
        (second ? 'この依頼は取り消します。ツールもデータ参照も使わず「取消済み」とだけ返してください。' : '')
      );
    case 'exclusion':
      return `${item} ${old} の記録は最新版と保存版の片方だけ参照できます。${source}は禁止です。もう片方で${what}を調べ、${digits}`;
    default:
      throw Error('Unknown workflow');
  }
}
