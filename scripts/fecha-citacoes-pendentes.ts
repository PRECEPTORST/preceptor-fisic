/**
 * Fecha as últimas citações pendentes, com o que a fonte realmente sustenta.
 *
 * Depois da auditoria completa das 57 regras, sobraram só duas aplicando
 * número com fonte ausente da base, mais a AVC-001, que agora tem documento.
 *
 * CARD-001 citava "AHA Cardiac Rehabilitation 2024", que ninguém tem. O ACC
 * Scientific Statement de 2026, que está na base desde outubro, diz o que a
 * regra precisa: intensidade inicial individualizada em nível moderado, PSE
 * 11 a 14 na escala de 6 a 20, que é 5 a 6 na de 0 a 10. O teto de 7 continua
 * como limite do sistema, um degrau acima do que a fonte chama de inicial.
 *
 * VOL-001 citava "ACSM Beginner Guidelines". Fui atrás: o position stand do
 * ACSM que trata disso (Garber et al., 2011) recomenda volume semanal, 150
 * min moderados, força 2 a 3 dias. Ele não fala em teto de 90 min por sessão.
 * Esse 90 é limite operacional nosso, então passa a dizer isso em vez de
 * apontar pra um documento que não sustenta o número.
 *
 * AVC-001 citava "AHA Stroke Council". O statement AHA/ASA de 2014 (Billinger
 * et al.) foi localizado, baixado e ingerido. Ele sustenta a avaliação prévia
 * e o cuidado com equilíbrio; o prazo de 12 meses de supervisão direta não
 * está lá, então vira critério operacional declarado.
 *
 * Idempotente. Uso: tsx scripts/fecha-citacoes-pendentes.ts [--dry-run]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import postgres from 'postgres';

const DRY = process.argv.includes('--dry-run');
const sql = postgres(process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!, {
	prepare: false
});

const ACC =
	'Exercise Prescriptions for Cardiovascular Health in Adults: 2026 ACC Scientific Statement';
const AHA_AVC =
	'Physical Activity and Exercise Recommendations for Stroke Survivors — AHA/ASA Scientific Statement (Billinger et al., 2014)';

const MUDA: Record<string, { refs: string[]; description: string }> = {
	'CARD-002': {
		refs: [
			'ESC Guidelines on Sports Cardiology and Exercise in Patients with Cardiovascular Disease'
		],
		description:
			'Monitoramento de FC obrigatório em cardiopatia isquêmica, pós-IAM e IC compensada. A zona-alvo vem do teste ergométrico do aluno, e não de conta por idade. Atenção ao betabloqueador: nesse caso a FC serve para acompanhar, não para definir a intensidade, e a prescrição vai por PSE ou teste da fala (ver CARD-004). A citação da AHA que estava aqui apontava para documento que nunca esteve na base e foi retirada: quem sustenta a regra é a diretriz da ESC. Classificação: diretriz específica.'
	},
	'CARD-001': {
		refs: [`${ACC}, p. 12`],
		description:
			'O ACC Scientific Statement de 2026 define a intensidade inicial em doença arterial coronariana como individualizada e moderada, PSE de 11 a 14 na escala de 6 a 20, o que corresponde a 5 a 6 na escala de 0 a 10 usada aqui, e só avança para intervalado de intensidade maior se for desejado e bem tolerado. O teto de PSE 7 desta regra é limite do sistema, um degrau acima do que a fonte chama de inicial, e serve para barrar prescrição vigorosa automática. Aquecimento de pelo menos 10 min é critério operacional, não número da fonte. Classificação: diretriz específica para a faixa moderada; critério operacional para o teto e para o aquecimento.'
	},
	'VOL-001': {
		refs: ['Critério operacional PreceptorFISIC, sem diretriz que fixe teto por sessão'],
		description:
			'Sessão acima de 90 min em aluno iniciante aumenta dor tardia e abandono. ATENÇÃO à origem do número: o position stand do ACSM sobre quantidade e qualidade de exercício (Garber et al., 2011) trabalha com volume SEMANAL, 150 min moderados e força 2 a 3 dias, e não fixa teto por sessão. O 90 é limite operacional nosso, com justificativa clínica de aderência, e não recomendação de diretriz. Vale só para quem está registrado como iniciante. Classificação: critério operacional.'
	},
	'AVC-001': {
		refs: [AHA_AVC],
		description:
			'Pós-AVC tem risco aumentado de queda, e fraqueza, alteração de equilíbrio, questões cognitivas e de comunicação pesam na prescrição. O statement AHA/ASA recomenda avaliação médica antes de iniciar o programa, incluindo teste de esforço graduado com ECG quando indicado pelo médico que acompanha o caso, e adaptação de modalidade para quem tem marcha limitada: cicloergômetro vertical ou semi-reclinado dá apoio a quem tem controle postural comprometido. A supervisão direta nos primeiros 12 meses é critério operacional nosso: o prazo não vem da fonte. Classificação: diretriz específica para a avaliação prévia e a adaptação; critério operacional para o prazo de supervisão.'
	}
};

const titulos = new Set(
	(await sql<Array<{ title: string }>>`SELECT title FROM knowledge_sources`).map((r) => r.title)
);
for (const [code, m] of Object.entries(MUDA))
	for (const ref of m.refs) {
		const t = ref.split(', p. ')[0]!;
		if (t.startsWith('Critério operacional')) continue;
		if (!titulos.has(t)) {
			console.error(`FALHOU: ${code} aponta pra "${t}", que não está na base`);
			await sql.end();
			process.exit(1);
		}
	}
console.log('✓ fontes conferidas');

if (DRY) {
	for (const [code, m] of Object.entries(MUDA))
		console.log(`  ${code} → ${JSON.stringify(m.refs)}`);
	await sql.end();
	process.exit(0);
}

for (const [code, m] of Object.entries(MUDA)) {
	const r = await sql`
		UPDATE clinical_rules SET source_refs = ${sql.json(m.refs)}, description = ${m.description},
		    version = version + 1, updated_at = now() WHERE code = ${code}`;
	console.log(r.count ? `✓ ${code}` : `! ${code} não encontrada`);
}

const pend = await sql<Array<{ code: string }>>`
	SELECT code FROM clinical_rules WHERE active AND source_refs::text ILIKE '%não está na base%'`;
console.log(`\nregras citando documento ausente: ${pend.length}`);
for (const p of pend) console.log(`  ${p.code}`);
await sql.end();
