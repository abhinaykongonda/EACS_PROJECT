// Redis stub mode for local/offline capstone deployment
const store = new Map();

const client = {
  get: async (key) => {
    return store.get(key) || null;
  },
  set: async (key, value) => {
    store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    return 'OK';
  },
  setEx: async (key, _seconds, value) => {
    store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    return 'OK';
  },
  del: async (key) => {
    const deleted = store.delete(key);
    return deleted ? 1 : 0;
  },
};

async function connectRedis() {
  console.log('Redis skipped (stub mode)');
  return Promise.resolve();
}

module.exports = { client, connectRedis };
