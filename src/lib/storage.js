export function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // đầy bộ nhớ: bỏ cache AI rồi thử lại
    try {
      localStorage.removeItem("qt.cache");
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }
}

export function addUsage(input, output) {
  const u = load("qt.usage", { in: 0, out: 0 });
  save("qt.usage", { in: u.in + input, out: u.out + output });
  window.dispatchEvent(new Event("qt-usage"));
}
