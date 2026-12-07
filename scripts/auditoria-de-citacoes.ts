/**
 * Auditoria: cada número que a regra aplica aparece na fonte que ela cita?
 *
 * Existe porque eu vinha achando esse tipo de problema aos pedaços, uma regra
 * de cada vez, e devolvendo lista nova toda semana. Isto varre TODAS as regras
 * ativas de uma vez.
 *
 * O que faz: pega os números que a regra aplica de verdade (o rule_dsl, não a
 * prosa), junta com os números citados na descrição, e procura cada um no
 * texto das fontes citadas. Número que não aparece em nenhuma delas é
 * candidato a limite operacional nosso escrito como se fosse diretriz.
 *
 * O que NÃO faz: julgar clínica. Número achado no documento pode estar lá em
 * outro contexto, como o 100 mg/dL da ADA, que é critério de pré-diabetes e
 * não gatilho de treino. A auditoria estreita a lista pra conferência humana,
 * ela não substitui a conferência.
 *
 * Uso: tsx scripts/auditoria-de-citacoes.ts [--verbose]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import postgres from 'postgres';

const VERBOSE = process.argv.includes('--verbose');
const sql = postgres(process.env.DATABASE_URL!, { prepare: false });

const norm = (s: string) =>
	s
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.replace(/\s+/g, ' ');

/** Números que a regra aplica de verdade, direto do DSL. */
function numerosDoDsl(dsl: Record<string, unknown>): string[] {
	const out: string[] = [];
	const f = (dsl?.forbid ?? {}) as Record<string, any>;
	if (f.intensity_above) out.push(String(f.intensity_above.value));
	if (f.volume_above) out.push(String(f.volume_above.value));
	const r = (dsl?.require ?? {}) as Record<string, any>;
	if (r.exercise_pattern_sessions)
		out.push(String(r.exercise_pattern_sessions.min_sessions_per_week));
	const w = (dsl?.when ?? {}) as Record<string, any>;
	for (const k of ['age_gte', 'age_lte']) if (w[k] != null) out.push(String(w[k]));
	if (w.months_since_surgery)
		for (const k of ['gte', 'lt'])
			if (w.months_since_surgery[k] != null) out.push(String(w.months_since_surgery[k]));
	return out;
}

/** Números clínicos citados na descrição: mg/dL, bpm, %, mmHg, PSE, RM. */
function numerosDaDescricao(d: string): string[] {
	const out = new Set<string>();
	for (const m of d.matchAll(/(\d{1,3})\s*(?:mg\/dL|bpm|mmHg|%|min|s\b)/gi)) out.add(m[1]!);
	for (const m of d.matchAll(/(?:PSE|EEP|RPE|Borg)\s*(?:de\s*)?(\d{1,2})/gi)) out.add(m[1]!);
	for (const m of d.matchAll(/(\d{1,2})\s*RM\b/gi)) out.add(m[1]!);
	return [...out];
}

const fontes = new Map<string, string>();
for (const r of await sql<Array<{ title: string; texto: string }>>`
	SELECT ks.title, string_agg(kc.content, ' ') AS texto
	FROM knowledge_sources ks JOIN knowledge_chunks kc ON kc.source_id = ks.id
	GROUP BY ks.title`)
	fontes.set(r.title, norm(r.texto));

type Achado = { code: string; title: string; numeros: string[]; refs: string[] };
const semFonte: Achado[] = [];
const naoConferido: Achado[] = [];
let ok = 0;

for (const r of await sql<any[]>`
	SELECT code, title, description, rule_dsl, source_refs FROM clinical_rules WHERE active ORDER BY code`) {
	const refs = (r.source_refs ?? []) as string[];
	const textos = refs
		.map(
			(ref) =>
				ref.split(', p. ')[0]!.split(', tabela')[0]!.split(', cap.')[0]!.split(', OBSERV')[0]!
		)
		.map((t) => fontes.get(t))
		.filter(Boolean) as string[];

	const nums = [
		...new Set([...numerosDoDsl(r.rule_dsl ?? {}), ...numerosDaDescricao(String(r.description))])
	].filter((n) => n !== '0' && n !== '1' && n !== '2' && n !== '3');

	if (nums.length === 0) {
		ok++;
		continue;
	}

	if (textos.length === 0) {
		semFonte.push({ code: r.code, title: r.title, numeros: nums, refs });
		continue;
	}
	const faltam = nums.filter((n) => !textos.some((t) => t.includes(n)));
	if (faltam.length === 0) ok++;
	else naoConferido.push({ code: r.code, title: r.title, numeros: faltam, refs });
}

console.log(`━ AUDITORIA · ${ok + semFonte.length + naoConferido.length} regras ativas\n`);
console.log(`✓ ${ok} com todos os números presentes na fonte citada, ou sem número a conferir\n`);

console.log(`▲ ${semFonte.length} aplicam número e a fonte citada NÃO está na base`);
for (const a of semFonte) {
	console.log(`   ${a.code} — ${a.title}`);
	console.log(`      números: ${a.numeros.join(', ')} · cita: ${a.refs.join(' | ').slice(0, 90)}`);
}

console.log(`\n▲ ${naoConferido.length} aplicam número que NÃO aparece no texto da fonte citada`);
for (const a of naoConferido) {
	console.log(`   ${a.code} — ${a.title}`);
	console.log(
		`      não achei: ${a.numeros.join(', ')} · em: ${a.refs.map((x) => x.slice(0, 45)).join(' | ')}`
	);
}

if (VERBOSE) console.log(`\n(fontes com texto indexado: ${fontes.size})`);
await sql.end();
