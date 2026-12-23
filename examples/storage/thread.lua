-- KEYS are the snapshot and its lease. ARGV are the operation, owner and optional snapshot.
local op, owner, ttl = ARGV[1], ARGV[2], 30000
if op == 'acquire' then
  return redis.call('SET', KEYS[2], owner, 'NX', 'PX', ttl)
end
if redis.call('GET', KEYS[2]) ~= owner then
  return redis.error_reply('Thread lock lost')
end
if op == 'renew' then
  return redis.call('PEXPIRE', KEYS[2], ttl)
elseif op == 'release' then
  return redis.call('DEL', KEYS[2])
elseif op == 'load' then
  return redis.call('GET', KEYS[1])
elseif op == 'save' then
  return redis.call('SET', KEYS[1], ARGV[3])
end
return redis.error_reply('Unknown thread operation')
