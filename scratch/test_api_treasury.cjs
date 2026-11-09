(async () => {
  try {
    const res = await fetch('http://127.0.0.1:4000/api/treasury/position?entityId=071be23b-3978-4b4b-bdb1-95448b881755&asOf=2026-11-09', {
      headers: {
        // We need auth header or cookie if protected
      }
    });
    console.log('Status:', res.status);
    const text = await res.text();
    console.log('Response:', text.slice(0, 300));
  } catch (err) {
    console.error('Fetch err:', err);
  }
})();
