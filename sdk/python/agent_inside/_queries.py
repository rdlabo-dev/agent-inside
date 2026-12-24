"""Build the same SQL for both SDKs. Only driver placeholders and database clocks differ."""

import json


def statements(dialect: str) -> dict[str, str]:
    now = {
        "mysql": "UNIX_TIMESTAMP()",
        "postgres": "floor(extract(epoch from clock_timestamp()))",
        "sqlite": "unixepoch()",
    }[dialect]
    conflict = "ON DUPLICATE KEY UPDATE id=id" if dialect == "mysql" else "ON CONFLICT (id) DO NOTHING"
    owned = f"WHERE id = ? AND owner = ? AND expires > {now}"
    queries = {
        "insert": f"INSERT INTO agent_inside_threads (id) VALUES (?) {conflict}",
        "acquire": f"UPDATE agent_inside_threads SET owner = ?, expires = {now} + 30 WHERE id = ? AND expires <= {now}",
        "renew": f"UPDATE agent_inside_threads SET expires = {now} + 30 {owned}",
        "load": f"SELECT body FROM agent_inside_threads {owned}",
        "save": f"UPDATE agent_inside_threads SET body = ? {owned}",
        "release": f"UPDATE agent_inside_threads SET owner = NULL, expires = 0 {owned}",
        "discard": f"DELETE FROM agent_inside_threads {owned} AND body IS NULL",
    }
    if dialect == "postgres":
        for operation, sql in queries.items():
            for i in range(sql.count("?")):
                sql = sql.replace("?", f"${i + 1}", 1)
            queries[operation] = sql
    return queries


if __name__ == "__main__":
    print("export default " + json.dumps({db: statements(db) for db in ("mysql", "postgres", "sqlite")}))
