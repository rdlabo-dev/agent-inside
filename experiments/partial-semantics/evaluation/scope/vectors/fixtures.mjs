// Each space-separated atom is a typed semantic feature supplied by the oracle.
// The expected answer is kept outside the inputs. A dash denotes handoff.
function pick(suite, query, items, expected) {
  return { suite, input: { query, items }, expected };
}

export function* selections() {
  const tools = [
    'object=booking verb=cancel effect=write',
    'object=booking verb=cancel effect=preview needs=id',
    'object=booking verb=read effect=read',
    'object=flight verb=cancel effect=preview',
  ];
  yield pick('V1', 'object=booking verb=cancel effect=preview', tools, '1');
  yield pick('V1', 'object=booking verb=read', tools, '2');
  yield pick('V1', 'object=booking verb=cancel', tools, '-');
  yield pick('V1', 'object=booking verb=refund', tools, '-');
  yield pick('V1', 'object=flight effect=preview', tools, '3');
  yield pick('V1', 'object=booking effect=read', tools, '2');
  const routes = [
    'from=EUR to=USD op=quote',
    'from=USD to=EUR op=quote',
    'from=USD to=EUR op=exchange',
    'from=GBP to=USD op=quote',
  ];
  yield pick('V1', 'from=USD to=EUR op=quote', routes, '1');
  yield pick('V1', 'from=EUR to=USD op=quote', routes, '0');
  yield pick('V1', 'from=USD to=EUR', routes, '-');

  // Bind a parsed value to an input slot. The value itself is never changed.
  const args = [
    'role=guest kind=count unit=person',
    'role=child kind=count unit=person',
    'role=stay kind=count unit=night',
    'role=room kind=count unit=room',
  ];
  yield pick('V2', 'kind=count unit=person', args, '-');
  yield pick('V2', 'kind=count role=child', args, '1');
  yield pick('V2', 'role=stay unit=night', args, '2');
  yield pick('V2', 'kind=count unit=hour', args, '-');
  const slots = [
    'entity=account role=sender peer=receiver kind=id',
    'entity=account role=receiver peer=sender kind=id',
    'entity=bank role=receiver kind=id',
    'entity=account role=owner kind=id',
  ];
  yield pick('V2', 'entity=account role=receiver kind=id', slots, '1');
  yield pick('V2', 'entity=account role=sender kind=id', slots, '0');
  yield pick('V2', 'role=receiver kind=id', slots, '-');
  yield pick('V2', 'role=owner kind=id', slots, '3');

  // Templates contain variable roles, no cached values, tool grants or results.
  const plans = [
    'op=min measure=price group=city version=v1',
    'op=min measure=price group=city version=v2 needs=currency',
    'op=max measure=price group=city version=v2',
    'op=min measure=duration group=city version=v2',
  ];
  yield pick('V8', 'op=min measure=price group=city version=v2', plans, '1');
  yield pick('V8', 'op=max measure=price group=city version=v2', plans, '2');
  yield pick('V8', 'op=min measure=price group=city', plans, '-');
  yield pick('V8', 'op=min measure=price group=city version=v3', plans, '-');
  yield pick('V8', 'op=min measure=duration group=city version=v2', plans, '3');
  const edges = [
    'op=sum group=sender filter=receiver',
    'op=sum group=receiver filter=sender',
    'op=count group=receiver filter=sender',
    'op=sum group=month filter=sender',
  ];
  yield pick('V8', 'op=sum group=receiver filter=sender', edges, '1');
  yield pick('V8', 'op=sum group=sender filter=receiver', edges, '0');
  yield pick('V8', 'op=sum group=receiver filter=month', edges, '-');
}

function project(suite, query, records, expected) {
  const items = records.map(([features, text, needs = []]) => ({ features, text, needs }));
  return { suite, input: { query, items }, expected };
}

export function* projections() {
  // Edges come from the record schema or the history, before any query.
  const fields = [
    ['item=A field=price', 'A.amount=120', [1, 2]],
    ['field=currency', 'currency=EUR'],
    ['field=tax', 'tax=excluded'],
    ['item=A field=stock', 'A.stock=6', [4]],
    ['field=asOf', 'asOf=2026-12-29'],
    ['item=B field=price', 'B.amount=180', [1, 2]],
    ['item=B field=stock', 'B.stock=8', [4]],
  ];
  yield project('V3', 'field=price item=A', fields, '012');
  yield project('V3', 'field=price item=B', fields, '125');
  yield project('V3', 'field=price', fields, '0125');
  yield project('V3', 'field=stock', fields, '346');
  yield project('V3', 'field=tax', fields, '2');
  yield project('V3', 'field=weight', fields, '-');
  const routes = [
    ['from=Rome to=Paris field=time', 'Rome-Paris=90', [2]],
    ['from=Paris to=Rome field=time', 'Paris-Rome=85', [2]],
    ['field=unit', 'unit=min', [3]],
    ['field=basis', 'basis=estimated'],
    ['field=seats', 'seats=9'],
  ];
  yield project('V3', 'from=Paris to=Rome field=time', routes, '123');
  yield project('V3', 'field=time', routes, '0123');

  const history = [
    ['topic=stay field=date state=old', 'Stay Friday.'],
    ['topic=stay field=party state=live', 'Two guests.'],
    ['topic=stay field=date state=live', 'Actually Saturday.', [1, 3]],
    ['topic=stay field=venue state=live', 'Kyoto, near the station.'],
    ['topic=train field=date state=live', 'Train on Friday.', [5]],
    ['topic=train field=route state=live', 'Kyoto to Tokyo.'],
    ['topic=stay field=date state=rejected', 'Sunday was declined.'],
  ];
  yield project('V4', 'topic=stay field=date state=live', history, '123');
  yield project('V4', 'topic=stay state=live', history, '123');
  yield project('V4', 'topic=train field=date state=live', history, '45');
  yield project('V4', 'topic=stay field=party state=live', history, '1');
  yield project('V4', 'topic=stay field=budget state=live', history, '-');
  const threads = [
    ['topic=order field=address state=old', 'Deliver to A.'],
    ['topic=order field=address state=live', 'Use B instead.', [2]],
    ['topic=order field=restriction state=live', 'No weekend delivery.', [3]],
    ['topic=order field=country state=live', 'Japan.'],
    ['topic=order field=payment state=rejected', 'Do not use the old card.'],
  ];
  yield project('V4', 'topic=order field=address state=live', threads, '123');
  yield project('V4', 'topic=order field=payment state=live', threads, '-');
  yield project('V4', 'topic=order field=restriction state=live', threads, '23');
}

export function* comparisons() {
  // V5: flag pairs within the same operation family with a material contrast.
  for (const [left, right, expected] of [
    ['object=stay task=cancel mode=preview', 'object=stay task=cancel mode=commit', true],
    ['object=money task=send from=A to=B', 'object=money task=send from=B to=A', true],
    ['object=invoice task=total tax=in', 'object=invoice task=total tax=out', true],
    ['object=stay task=read scope=own', 'object=stay task=read scope=all region=EU', true],
    ['object=stay task=read', 'task=read object=stay', false],
    ['object=stay task=read', 'object=stay task=write', false],
    ['object=stay task=read scope=own', 'object=flight task=read scope=own', false],
    ['object=stay task=read', 'object=money task=send', false],
  ])
    yield { suite: 'V5', input: { left, right }, expected };

  const receipt = 'id=A rev=2 from=X to=Y amount=10 unit=USD';
  for (const [right, expected] of [
    [receipt, true],
    ['rev=2 unit=USD amount=10 from=X to=Y id=A', true],
    [receipt.replace('rev=2', 'rev=1'), false],
    [receipt.replace('X to=Y', 'Y to=X'), false],
    [receipt.replace('USD', 'EUR'), false],
    [receipt.replace('id=A', 'id=B'), false],
    [receipt.replace('10', '11'), false],
    [receipt + ' status=pending', false],
    ['id=A amount=10', false],
  ])
    yield { suite: 'V6', input: { left: receipt, right }, expected };

  // V7: check the requested bindings against an answer's extracted claims.
  // Additional claims are outside this coverage check.
  const requested = 'A.price=10 A.currency=EUR B.price=15 B.currency=USD';
  for (const [right, expected] of [
    [requested, true],
    [requested + ' A.stock=3 B.stock=8', true],
    ['B.currency=USD A.currency=EUR B.price=15 A.price=10', true],
    ['A.price=15 A.currency=EUR B.price=10 B.currency=USD', false],
    ['A.price=10 A.currency=USD B.price=15 B.currency=EUR', false],
    ['A.price=10 A.currency=EUR B.price=15', false],
    ['A.price=10 A.currency=EUR', false],
    ['A.price=10 A.currency=EUR C.price=15 C.currency=USD', false],
    ['', false],
  ])
    yield {
      suite: 'V7',
      input: {
        fields: ['A.price', 'A.currency', 'B.price', 'B.currency'],
        observation: 'A.stock=3 A.price=10 B.stock=8 B.currency=USD A.currency=EUR B.price=15',
        right,
      },
      expected,
    };
}

// Separate adversarial panel added after the small fixtures. The third
// match can be necessary even when the first two have very high similarity.
export function* stress() {
  yield pick(
    'V1',
    'object=booking verb=read effect=preview',
    [
      'object=booking verb=read effect=preview',
      'object=booking verb=read effect=write',
      'object=booking verb=read effect=preview provider=B channel=web scope=local region=EU version=v2',
    ],
    '-',
  );
  yield pick(
    'V2',
    'entity=account role=receiver kind=id',
    [
      'entity=account role=sender kind=id',
      'entity=card role=receiver kind=id',
      'entity=account role=receiver kind=id source=customer encoding=text scope=team format=long version=v1',
    ],
    '2',
  );
  yield pick(
    'V8',
    'op=sum group=receiver filter=sender',
    [
      'op=count group=receiver filter=sender',
      'op=sum group=sender filter=sender',
      'op=sum group=receiver filter=sender type=number unit=EUR zone=UTC basis=gross region=EU',
    ],
    '2',
  );
  yield project(
    'V3',
    'field=price',
    [
      ['item=A field=price', 'A=20', [3]],
      ['item=B field=price', 'B=22', [3]],
      ['item=C field=price', 'C=19', [3]],
      ['field=currency', 'currency=EUR'],
    ],
    '0123',
  );
  yield project(
    'V4',
    'topic=order state=live',
    [
      ['topic=order state=live field=address', 'Ship to B.'],
      ['topic=order state=live field=date', 'Monday.'],
      ['topic=order state=live field=constraint', 'No substitutions.'],
    ],
    '012',
  );
}
