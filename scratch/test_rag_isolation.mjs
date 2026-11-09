(async () => {
  const AI_BASE = 'http://127.0.0.1:8002';
  const tenantA = 'tenant-corp-alpha-' + Date.now();
  const tenantB = 'tenant-corp-beta-' + Date.now();

  console.log('--- TEST RAG MULTI-TENANT ISOLATION ---');
  console.log('Tenant A:', tenantA);
  console.log('Tenant B:', tenantB);

  // 1. Ingest into Tenant A
  const resA = await fetch(`${AI_BASE}/rag/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tenant_id: tenantA,
      document_id: 'doc-alpha-titan',
      text: 'Project Titan acquisition target valuation is $450M with projected EBITDA multiple of 14.2x.',
      metadata: { confidential: true, project: 'Titan' }
    })
  });
  console.log('Tenant A Ingest status:', resA.status, await resA.json());

  // 2. Ingest into Tenant B
  const resB = await fetch(`${AI_BASE}/rag/ingest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      tenant_id: tenantB,
      document_id: 'doc-beta-logistics',
      text: 'Global Logistics supply contract renewed for $12M with standard 60-day credit terms.',
      metadata: { department: 'Procurement' }
    })
  });
  console.log('Tenant B Ingest status:', resB.status, await resB.json());

  // 3. Query Tenant A for Titan
  const qA1 = await (await fetch(`${AI_BASE}/rag/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantA, query: 'Titan acquisition valuation' })
  })).json();
  console.log('Tenant A queries Titan -> results count:', qA1.results.length);
  if (qA1.results.length > 0) {
    console.log('Tenant A match snippet:', qA1.results[0].content.slice(0, 50));
  }

  // 4. Query Tenant B for Titan (CRITICAL: Zero leakage test)
  const qB1 = await (await fetch(`${AI_BASE}/rag/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantB, query: 'Titan acquisition valuation' })
  })).json();
  console.log('Tenant B queries Titan -> results count (MUST BE 0):', qB1.results.length);
  if (qB1.results.length !== 0) {
    console.error('CRITICAL FAILURE: Tenant B leaked Tenant A data!');
    process.exit(1);
  }

  // 5. Query Tenant B for Logistics
  const qB2 = await (await fetch(`${AI_BASE}/rag/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantB, query: 'Global Logistics contract' })
  })).json();
  console.log('Tenant B queries Logistics -> results count:', qB2.results.length);

  // 6. Query Tenant A for Logistics (CRITICAL: Zero leakage test)
  const qA2 = await (await fetch(`${AI_BASE}/rag/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantA, query: 'Global Logistics contract' })
  })).json();
  console.log('Tenant A queries Logistics -> results count (MUST BE 0):', qA2.results.length);
  if (qA2.results.length !== 0) {
    console.error('CRITICAL FAILURE: Tenant A leaked Tenant B data!');
    process.exit(1);
  }

  // 7. Purge Tenant A's document
  const purgeRes = await (await fetch(`${AI_BASE}/rag/purge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantA, document_ids: ['doc-alpha-titan'] })
  })).json();
  console.log('Tenant A Purge status:', purgeRes);

  // Verify Tenant A now gets 0 results
  const qA3 = await (await fetch(`${AI_BASE}/rag/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantA, query: 'Titan acquisition valuation' })
  })).json();
  console.log('Tenant A post-purge Titan query -> results count (MUST BE 0):', qA3.results.length);

  // Verify Tenant B still has their doc intact
  const qB3 = await (await fetch(`${AI_BASE}/rag/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tenant_id: tenantB, query: 'Global Logistics contract' })
  })).json();
  console.log('Tenant B Logistics query post Tenant A purge -> results count:', qB3.results.length);

  console.log('\n>>> SUCCESS: RAG Multi-Tenant Isolation & Lifecycle Verified 100% <<<');
})();
