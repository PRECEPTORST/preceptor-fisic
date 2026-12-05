/**
 * Fecha as duas citações que estavam marcadas como pendentes.
 *
 * O parecer dos doutores (04/12/2026) citou dois documentos que não vieram
 * anexados: o artigo da NSCA sobre frequência de treinamento resistido, que
 * veio como link, e a diretriz da OMS de 2023 sobre dor lombar crônica
 * primária. Enquanto eles não estavam na base, a VOL-002 e a LOMB-001
 * citavam "documento ainda não está na base", que é honesto e inútil pro
 * doutor que quer conferir.
 *
 * Os dois foram buscados e ingeridos:
 *
 *   - OMS 2023: baixada de iris.who.int, 274 páginas, 274 chunks.
 *   - NSCA: a página responde 403 pra fetch automatizado, então foi lida no
 *     navegador e transcrita em docs/fontes/. O trecho que importa está lá
 *     literal: avançado treina de 4 a 6 dias por semana, e é comum usar duplo
 *     split com duas sessões no mesmo dia, o que leva de 8 a 12 sessões
 *     semanais. É exatamente o que derrubou a VOL-002 como bloqueio.
 *
 * Idempotente. Uso: tsx scripts/fontes-nsca-e-oms-lombar.ts [--dry-run]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import postgres from 'postgres';

const DRY = process.argv.includes('--dry-run');
const sql = postgres(process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!, {
	prepare: false
});

const NSCA =
	'NSCA — Determination of Resistance Training Frequency (Essentials of Personal Training, 2ª ed., via Kinetic Select 2017)';
const OMS =
	'WHO guideline for non-surgical management of chronic primary low back pain in adults in primary and community care settings (2023)';
const PARECER = 'Parecer clínico PreceptorFISIC (Jonas e Anna, 04/12/2026)';

const titulos = new Set(
	(await sql<Array<{ title: string }>>`SELECT title FROM knowledge_sources`).map((r) => r.title)
);
for (const t of [NSCA, OMS]) {
	if (!titulos.has(t)) {
		console.error(`FALHOU: "${t.slice(0, 60)}" não está na base`);
		await sql.end();
		process.exit(1);
	}
}
console.log('✓ as duas fontes existem na base');

if (DRY) {
	console.log('--dry-run: VOL-002 citaria a NSCA, LOMB-001 citaria a OMS 2023.');
	await sql.end();
	process.exit(0);
}

const a = await sql`
	UPDATE clinical_rules SET source_refs = ${sql.json([NSCA, PARECER])},
	    version = version + 1, updated_at = now()
	WHERE code = 'VOL-002'`;
const b = await sql`
	UPDATE clinical_rules SET source_refs = ${sql.json([OMS, PARECER])},
	    version = version + 1, updated_at = now()
	WHERE code = 'LOMB-001'`;
console.log(`✓ VOL-002 (${a.count}) · LOMB-001 (${b.count})`);

const pend = await sql<Array<{ code: string; r: string }>>`
	SELECT code, source_refs::text AS r FROM clinical_rules
	WHERE active AND source_refs::text ILIKE '%não está na base%' ORDER BY code`;
console.log(`\ncitações ainda pendentes: ${pend.length}`);
for (const p of pend) console.log(`  ${p.code}: ${p.r}`);
await sql.end();
