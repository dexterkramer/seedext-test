import assert from 'node:assert/strict';

// Only the isolated Seedext fixture has globally distinct, single-source labels.
export function fixtureIds(compose: (...args: string[]) => string, database = 'seedext_test') {
  const sql = ['Organization', 'User', 'Meeting']
    .map((table) => `SELECT "externalId", id FROM "${table}" WHERE "sourceSystem" = 'seedext'`)
    .join(' UNION ALL ');
  const rows = compose(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-U',
    database,
    '-d',
    database,
    '-Atc',
    sql,
  );
  const ids = new Map<string, string>();
  for (const row of rows.split(/\r?\n/)) {
    const [external, id] = row.split('|');
    assert.ok(external && id && !ids.has(external));
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    ids.set(external, id);
  }
  assert.equal(ids.size, 36);
  assert.equal(new Set(ids.values()).size, 36);
  return (key: string) => {
    const value = ids.get(key);
    assert.ok(value, 'Unknown fixture label: ' + key);
    return value;
  };
}
