-- Read both fields together. Version zero is reserved for creation.
local version = redis.call('HGET', KEYS[1], 'version')
if version == '0' or (not version and redis.call('EXISTS', KEYS[1]) == 1) then
  return redis.error_reply('Invalid thread version')
end
if #ARGV == 0 then
  if not version then return nil end
  return {redis.call('HGET', KEYS[1], 'state'), version}
end
if (version or '0') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'state', ARGV[2], 'version', string.format('%.0f', tonumber(ARGV[1]) + 1))
return 1
