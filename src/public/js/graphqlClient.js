window.AlifGraphQL = (function () {
  async function request(query, variables = {}) {
    const token = localStorage.getItem('alifmart_token') || '';
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch('/graphql', {
      method: 'POST',
      headers,
      body: JSON.stringify({ query, variables })
    });

    const json = await res.json();
    if (json.errors && json.errors.length > 0) {
      throw new Error(json.errors[0].message || 'GraphQL error');
    }
    return json.data;
  }

  return { request };
})();
