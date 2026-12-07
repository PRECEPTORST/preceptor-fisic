/**
 * Casa cada citação com o documento que está na base, ou marca como pendente.
 *
 * Quinze regras do lote original citavam documento por apelido: "AHA 2024",
 * "ADA Standards of Care 2025", "Guia de Treinamento Aeróbio". O doutor abre o
 * plano, vê a restrição citando "AHA 2024" e não acha nada, porque não existe
 * documento com esse nome na base.
 *
 * ── O método, que não é casar por nome ─────────────────────────────────────
 *
 * Semelhança de nome é o que estraga esse tipo de arrumação: "AHA 2024" casa
 * com qualquer documento da AHA, e eu carimbaria uma fonte que não sustenta a
 * regra. O que decide é o CONTEÚDO: pego o que a regra afirma de concreto, o
 * número, e procuro essa afirmação dentro do candidato. Três resultados:
 *
 *   CONFIRMADA  o documento contém a afirmação → cita com o título exato
 *   SEM FONTE   não existe documento → marca pendente, vai pro Jonas
 *   CONFLITO    o documento diz outra coisa → vai pro Jonas, com o trecho
 *
 * ── O que apareceu ─────────────────────────────────────────────────────────
 *
 * Oito casos eram só apelido: os três guias dos doutores (HIV, LCA, aeróbio),
 * o Culvenor, a ESC e a ADA. Os documentos estavam na base o tempo todo, com
 * o título completo.
 *
 * A ADA é o caso que mostra por que conferir conteúdo importa. A DM-001 cita
 * "ADA Standards of Care 2025" e a base tem os Standards. Só que o "100 mg/dL"
 * que aparece lá é critério de pré-diabetes, não gatilho de suspender treino.
 * Quem sustenta a regra é o posicionamento de exercício da ADA (Colberg et
 * al., 2016), que é outro documento. Casar por nome teria apontado pro errado.
 *
 * E um conflito, que é o achado que vale mais que a arrumação: a CV-RISK-001
 * exige teste ergométrico antes de iniciar intensidade moderada em quem tem
 * risco CV alto. O ACC Scientific Statement de 2026, que está na base, diz o
 * contrário: "routine exercise testing is not required before exercise
 * prescription for most asymptomatic or clinically stable individuals, and
 * unnecessary testing may create barriers to exercise initiation". Não é uma
 * regra sem fonte, é uma regra que a fonte mais recente contradiz. Fica como
 * está até o Jonas decidir.
 *
 * Idempotente. Uso: tsx scripts/casamento-de-citacoes.ts [--dry-run]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import postgres from 'postgres';

const DRY = process.argv.includes('--dry-run');
const sql = postgres(process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!, {
	prepare: false
});

const PVHIV =
	'Prescrição de Exercício Físico para Pessoas Vivendo com HIV (PVHIV) — protocolo PreceptorFISIC';
const LCA =
	'Reabilitação e Fortalecimento do LCA e Menisco — fases pré-op a 12+ meses (protocolo PreceptorFISIC)';
const CULVENOR = 'Lesão de LCA e menisco (Culvenor et al.)';
const AEROBIO =
	'Treinamento Aeróbio — zonas, fórmulas e prescrição por condição (protocolo PreceptorFISIC)';
const ESC =
	'ESC Guidelines on Sports Cardiology and Exercise in Patients with Cardiovascular Disease';
const ADA_EXERCICIO =
	'Physical Activity/Exercise and Diabetes: A Position Statement of the American Diabetes Association (Colberg et al., 2016)';
const ONCO = 'Critical Reviews in Oncology / Hematology — exercício em oncologia';
const ACC =
	'Exercise Prescriptions for Cardiovascular Health in Adults: 2026 ACC Scientific Statement';
const ACSM10 = 'Diretrizes do ACSM — 10ª edição';
const PEND = (s: string) => `${s} (documento ainda não está na base)`;

/** code → citações novas. Só entra aqui o que foi conferido por conteúdo. */
const CONFIRMADAS: Record<string, string[]> = {
	'HIV-001': [PVHIV],
	'HIV-002': [PVHIV],
	'HIV-003': [PVHIV],
	'LCA-001': [`${LCA}, cap. 6`],
	'LCA-002': [`${LCA}, cap. 7`],
	'LCA-003': [`${LCA}, cap. 8`],
	'LCA-004': [LCA, CULVENOR],
	'CARD-004': [`${AEROBIO}, OBSERVAÇÕES`],
	'FA-001': [AEROBIO, ACSM10],
	'CARD-002': [ESC, PEND('AHA — posicionamento de reabilitação cardíaca')],
	'CARD-003': [ACC],
	'DM-001': [ADA_EXERCICIO],
	'DM-002': [ADA_EXERCICIO],
	'ONC-001': [ONCO]
};

/** Sem documento na base. A citação passa a dizer isso na cara. */
const PENDENTES: Record<string, string[]> = {
	'AVC-001': [PEND('AHA Stroke Council — exercício pós-AVC')],
	'CARD-001': [PEND('AHA — posicionamento de reabilitação cardíaca')],
	'CV-RISK-001': [PEND('AHA Risk Stratification')],
	'VOL-001': [PEND('ACSM Beginner Guidelines')]
};

/** Descrições que ganham a origem do número, pra não parecer diretriz. */
const DESCRICOES: Record<string, string> = {
	'DM-001':
		'O posicionamento da ADA sobre exercício e diabetes (Colberg et al., 2016) manda checar a glicemia antes do treino e ajustar carboidrato conforme o resultado. O corte de 100 mg/dL para oferecer carboidrato antes de começar é limite operacional do sistema, e não número da diretriz: ela trabalha com faixas e com ajuste individual de insulina e carboidrato. Os Standards of Care da ADA, que também estão na base, tratam de diagnóstico e manejo clínico, não de gatilho de suspensão de sessão.',
	'ONC-001':
		'Câncer em tratamento treina em intensidade moderada. A revisão de oncologia na base prescreve 50 a 75% do VO2máx ou da FC de reserva, 60 a 80% da FCmáx, ou PSE de 11 a 14 na escala de 6 a 20, o que corresponde a até 6 na escala de 0 a 10 usada aqui. Duração de pelo menos 20 a 30 min, com blocos curtos e intervalos para quem está descondicionado, e progressão lenta: atingir frequência e duração antes de subir a intensidade.',
	'CV-RISK-001':
		'Risco CV alto ou muito alto exige avaliação antes de iniciar programa de intensidade moderada ou acima. ATENÇÃO, regra em revisão: o ACC Scientific Statement de 2026, que está na base, afirma que teste ergométrico de rotina NÃO é necessário antes da prescrição para a maioria dos indivíduos assintomáticos ou clinicamente estáveis, e que teste desnecessário cria barreira para começar a treinar. Ele reserva o teste para condições de risco mais alto e para casos específicos. Esta regra continua valendo como critério conservador do sistema até os doutores decidirem, e não como exigência de diretriz.'
};

/* ────────── execução ────────── */

const titulos = new Set(
	(await sql<Array<{ title: string }>>`SELECT title FROM knowledge_sources`).map((r) => r.title)
);
const faltando = [...Object.values(CONFIRMADAS).flat()]
	.filter((ref) => !ref.includes('não está na base'))
	.map((ref) => ref.split(', cap.')[0]!.split(', OBSERV')[0]!)
	.filter((t) => !titulos.has(t));
if (faltando.length > 0) {
	console.error('FALHOU: citação confirmada apontando pra fonte que não existe:');
	for (const f of [...new Set(faltando)]) console.error(`  ${f}`);
	await sql.end();
	process.exit(1);
}
console.log('✓ todas as fontes das confirmadas existem na base');

const TODAS = { ...CONFIRMADAS, ...PENDENTES };

console.log('\n━ ANTES');
for (const r of await sql`
	SELECT code, source_refs::text AS refs FROM clinical_rules
	WHERE code = ANY(${Object.keys(TODAS)}) ORDER BY code`)
	console.log(`  ${r.code}: ${r.refs}`);

if (DRY) {
	console.log('\n--dry-run: nada gravado.');
	for (const [code, refs] of Object.entries(TODAS))
		console.log(`  ${code} → ${JSON.stringify(refs)}`);
	await sql.end();
	process.exit(0);
}

for (const [code, refs] of Object.entries(TODAS)) {
	const desc = DESCRICOES[code];
	const r = desc
		? await sql`
			UPDATE clinical_rules SET source_refs = ${sql.json(refs)}, description = ${desc},
			    version = version + 1, updated_at = now() WHERE code = ${code}`
		: await sql`
			UPDATE clinical_rules SET source_refs = ${sql.json(refs)},
			    version = version + 1, updated_at = now() WHERE code = ${code}`;
	console.log(r.count ? `✓ ${code}` : `! ${code} não encontrada`);
}

console.log('\n━ DEPOIS');
for (const r of await sql`
	SELECT code, source_refs::text AS refs FROM clinical_rules
	WHERE code = ANY(${Object.keys(TODAS)}) ORDER BY code`)
	console.log(`  ${r.code}: ${r.refs}`);

// Varredura final: toda citação de regra ativa tem que apontar pra fonte que
// existe, ou dizer que não existe.
const sobrou: string[] = [];
for (const r of await sql<Array<{ code: string; source_refs: string[] }>>`
	SELECT code, source_refs FROM clinical_rules WHERE active`) {
	for (const ref of r.source_refs ?? []) {
		if (ref.includes('não está na base') || ref.startsWith('Parecer clínico')) continue;
		const t = ref
			.split(', p. ')[0]!
			.split(', tabela')[0]!
			.split(', cap.')[0]!
			.split(', OBSERV')[0]!;
		if (!titulos.has(t)) sobrou.push(`${r.code}: ${ref}`);
	}
}
console.log(`\ncitações ainda sem fonte conferível: ${sobrou.length}`);
for (const s of sobrou) console.log(`  ${s}`);
await sql.end();
