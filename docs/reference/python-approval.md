# 承認 API リファレンス（Python）

## プレビューのフィールド

プレビューから次のフィールドを返します。変更案はシリアライズ後に16 KiB 以内に収めます。

| プロパティ | 型 | 必須 | 既定値 | 説明 |
| --- | --- | --- | --- | --- |
| `revision` | 文字列 | はい | — | 重要な条件をすべて反映した非公開の版識別子。空白のみは不可。確定時に再確認します。 |
| `summary` | 文字列 | はい | — | 変更案の説明。空白のみは不可。 |
| `changes` | オブジェクト | はい | — | 影響を示す空でない公開フィールド。 |
| `warnings` | 文字列のリスト | いいえ | なし | 判断を求める前に各警告を表示します。 |

### 変更点を利用者に示す

`context.quote(4)` は保存せずに変更内容を計算します。`revision` は非公開にし、要約、変更点、警告を利用者に表示します。ここでの `total` はドル単位です。[プレビューの全フィールド](#プレビューのフィールド)を参照してください。

```json
{
  "revision": "B42:2:100:4:200",
  "summary": "今夜の予約 B42 を変更しますか？",
  "changes": {
    "guests": { "before": 2, "after": 4 },
    "total": { "before": 100, "after": 200 }
  }
}
```

### 保存時に承認済みの条件を確認する

この例では `update_booking` を定義します。SDK が保存済みの変更案やレシートを読む `update_booking.restore()` を追加します。ツール ID は `booking.update` に固定し、保存済みスレッドの再開時は登録名も維持します。スレッドの変更案ごとに固有の `action_id` が付き、承認された `revision` が渡ります。

`revision` または `action_id` に既定値がなければ、`preview=False` では実行前に `TypeError` が発生します。
エージェントと MCP のアクションでは `context`、`revision`、`action_id` をキーワード専用引数として宣言します。業務データの `action_id` には別のツール引数名を割り当てます。

確定時に `context.change` はアクセス権、人数、承認済みの版を確認し、アクション ID ごとに最大1回だけ保存します。これらをアトミックに行います。確定時に版が変わり、何も書き込まなかったとサービスが確認できれば、ハンドラーは `{"status": "version_conflict"}` を返せます。SDK は呼び出し元に `not_executed` を返します。

初回、判断、復元で同じ契約バージョンを使います。直接呼び出しの既定値はツール ID です。

## 判断と復旧のオプション

Python の引数名で生の JSON 値を渡します。入れ子の Pydantic モデルは元の辞書を渡すと、各プレビューで同じ入力を1回ずつ検証できます。検証用の別名には一意の文字列を使います。ラッパーは `action`、`action_id`、`storage`、`version`、`preview`、`approval_timeout_ms` をホスト用に予約しています。通信上の名前が一致する場合はフィールドの別名を使います。

関数とフォームでは[直接呼び出しのオプション](python-tools.md#直接呼び出しのオプション)を使います。チャットは[判断の引数](python-agent.md#承認と拒否)と[結果のフィールド](python-agent.md#結果)、MCP は[ホストの承認](../examples/python-mcp.md#ホストで変更を承認する)を参照してください。

## 承認の有効期間を設定する

変更案の有効期間は既定で15分です。5分にするには `approval_timeout_ms=5 * 60 * 1000` を `update_booking`、`agent.run`、またはホストの `handle` オプションで `context` と一緒に渡します。ミリ秒単位の正の整数を指定します。
有効期間は提案時に設定します。判断時には変更できません。
有効期間は変更案の発行時に始まります。復元しても期限は変わりません。条件が変わると、新しい変更案に同じ長さの有効期間が設定され、改めて判断が必要になります。次の実行では再指定しなければ既定値に戻ります。

## フォームの編集

[フォームハンドラー](../python/approval.md#フォームで承認を求める)を基に実装します。

[承認待ちの変更案を差し替える](../python/approval.md#利用者が変更案を編集できるようにする)

### 既存のフォームで変更案を作成する

`form` はアプリの予約フォームです。ツールを持たないモデルが値を入力し、利用者はプレビューを求める前に値を編集できます。フォームから編集後の値で関数を直接呼び出します。

検証で編集対象の値が変わらない場合だけ入力スキーマを再利用します。変わる場合はフォーム用の単純なスキーマを使い、提案時に一度だけ変換します。

```python
from agent_inside import Agent
from booking import update_booking

async def fill_draft(model, form, storage):
    draft = await Agent(model).run(
        "人数を2人増やしてください", storage=storage, ephemeral={"guests": 2}, output=update_booking.inputs
    )
    if isinstance(draft.output, update_booking.inputs):
        form.fill(draft.output.model_dump())

await fill_draft(model, form, storage)
```

## 関連資料

- [保存と確定の保証](../python/approval.md#予約サービスに変更を保存する)
- [復旧](../python/approval.md#承認後に応答が届かなかった場合)

- [料金計算](../../test/booking.py)
- [SQLite ストレージ](../../examples/storage/sqlite_store.py)
- [フォームでの承認](../../test/direct.py)
- [再起動テスト](../../test/journey.py)
