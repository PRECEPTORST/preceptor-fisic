/**
 * Parecer do Jonas e da Anna sobre os oito pontos que eu levantei, aplicado.
 *
 * Documento "QUESTIONAMENTO PRECEPTORFISIC", recebido em 04/12/2026. Eles
 * separaram, e essa separação virou a régua de tudo aqui:
 *
 *   1. recomendação sustentada por diretriz;
 *   2. regra operacional de segurança, que é limite conservador NOSSO com
 *      justificativa clínica;
 *   3. critério individualizado, que depende do aluno no dia.
 *
 * Várias regras do sistema eram do tipo 2 e estavam escritas como se fossem do
 * tipo 1. O parecer corrige isso, e é a maior parte do que este script faz.
 *
 * ── O que muda ─────────────────────────────────────────────────────────────
 *
 * VOL-002  deixa de ser bloqueio e vira alerta de recuperação. A NSCA descreve
 *          4 a 6 dias/semana para avançado e reconhece rotinas com mais, até
 *          duas sessões no mesmo dia. "Mais de 6" não é excesso por si só.
 *
 * IDOSO-002 sai de cena. Idade sozinha não define intensidade máxima: pessoas
 *          de 75+ têm capacidade funcional muito diferente entre si. Quem
 *          decide é fragilidade, queda, estabilidade clínica, e isso já está
 *          nos critérios de Fried e nas regras de idoso frágil.
 *
 * DPOC-002 perde o teto rígido de PSE 6 e vira monitoramento. PSE global e
 *          dispneia Borg CR10 usam os mesmos números e medem coisas
 *          diferentes, como eu tinha levantado; eles confirmaram e pediram
 *          acompanhamento das duas, mais SpO2 e sintomas.
 *
 * DPOC-001 ganha a escada de SpO2 no lugar do corte seco em 88%, e passa a
 *          citar o ATS/ERS, que finalmente está na base.
 *
 * HTA-002  mantém o teto de 8 com o nome certo: bloqueio conservador da
 *          prescrição automática, não contraindicação médica. Faixa habitual
 *          5 a 6; 3 a 4 para sedentário.
 *
 * OBE-001  mantém PSE 6 como teto inicial e PERDE as oito semanas, que foram
 *          atribuídas à diretriz de 2025 e não estão nela.
 *
 * HEP-*    duas regras novas, depois de corrigir a taxonomia: compensada e
 *          descompensada classificam CIRROSE, não toda doença hepática.
 *
 * LOMB-*   uma regra nova de triagem. A OMS 2023 recomenda exercício na dor
 *          lombar crônica primária, e eles exigem investigar sinais de alerta
 *          antes. Não existe proibição universal de flexão, rotação,
 *          agachamento ou levantamento, e eu não vou criar uma.
 *
 * Idempotente. Uso: tsx scripts/parecer-doutores-2026-12.ts [--dry-run]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import postgres from 'postgres';
import type { RuleDSL } from '../src/lib/server/db/schema';

const DRY = process.argv.includes('--dry-run');
const sql = postgres(process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!, {
	prepare: false
});

const ATS_ERS =
	'An Official ATS/ERS Statement: Key Concepts and Advances in Pulmonary Rehabilitation (Spruit et al., 2013)';
const AASLD =
	'Malnutrition, Frailty, and Sarcopenia in Patients With Cirrhosis: 2021 Practice Guidance by the AASLD (Lai et al., 2021)';
const OBESIDADE_2025 =
	'Diretriz Brasileira de Obesidade 2025 — manejo da obesidade e prevenção de doença cardiovascular (Saraiva et al., 2025)';
const ACSM10 = 'Diretrizes do ACSM — 10ª edição';
const PARECER = 'Parecer clínico PreceptorFISIC (Jonas e Anna, 04/12/2026)';
/** A OMS 2023 de dor lombar é citada no parecer e não veio o arquivo. */
const OMS_LOMBAR =
	'WHO guideline for non-surgical management of chronic primary low back pain (2023) (documento ainda não está na base)';

/* ────────── taxonomia ────────── */

const TAGS = [
	// Rótulo corrigido: o par compensada/descompensada é de CIRROSE. A tag em
	// si não muda, senão todo aluno já classificado perderia a condição.
	{ tag: 'doenca_hepatica_compensada', label: 'Cirrose compensada', category: 'hepatico' },
	{ tag: 'doenca_hepatica_descompensada', label: 'Cirrose descompensada', category: 'hepatico' },
	{
		tag: 'doenca_hepatica_sem_cirrose',
		label: 'Doença hepática sem cirrose',
		category: 'hepatico'
	}
];

/* ────────── regras ────────── */

type Regra = {
	code: string;
	title: string;
	description: string;
	severity: 'red' | 'yellow' | 'green';
	tags: string[];
	dsl: RuleDSL;
	refs: string[];
};

const REGRAS: Regra[] = [
	{
		code: 'DPOC-001',
		title: 'DPOC — oximetria com escada de conduta por SpO2',
		description:
			'Oximetria de pulso obrigatória. A conduta é por faixa, e não por um corte único: SpO2 igual ou acima de 90% com aluno estável, mantém o exercício como prescrito; entre 88% e 89%, reduz a intensidade e reavalia sintomas e tendência da saturação; abaixo de 88%, pausa o esforço, confirma a leitura do oxímetro e avalia a recuperação; saturação persistentemente baixa ou com sintomas importantes encerra a sessão e encaminha. Dor torácica, síncope, confusão ou desconforto respiratório intenso interrompem na hora, com atendimento urgente. Aluno com hipoxemia basal, oxigenoterapia prescrita ou meta individualizada tem regra própria, definida pelo doutor.',
		severity: 'red',
		tags: ['dpoc_leve', 'dpoc_moderada', 'dpoc_grave', 'pos_covid_longo'],
		dsl: {
			when: {
				condition_tags_any: ['dpoc_leve', 'dpoc_moderada', 'dpoc_grave', 'pos_covid_longo']
			},
			require: { monitoring: ['SpO2', 'oximetria'] }
		},
		refs: [ATS_ERS, PARECER]
	},
	{
		// O teto de PSE sai. Eles pediram monitoramento multidimensional no
		// lugar da regra única, porque PSE global e dispneia Borg CR10 usam a
		// mesma escala numérica e medem percepções diferentes.
		code: 'DPOC-002',
		title: 'DPOC grave — acompanhar dispneia e esforço como medidas separadas',
		description:
			'A referência subjetiva respiratória é a dispneia na escala Borg CR10; a PSE global serve como controle complementar da carga total. São escalas diferentes, apesar de usarem os mesmos números. A faixa de dispneia de cerca de 3 a 6 pode ser usada em programa individualizado de reabilitação pulmonar, dependendo do protocolo, e não é teto universal. Acompanhar as duas, mais SpO2 e sintomas clínicos, que têm prioridade sobre qualquer número.',
		severity: 'yellow',
		tags: ['dpoc_grave'],
		dsl: {
			when: { condition_tags_any: ['dpoc_grave'] },
			require: { monitoring: ['dispneia', 'PSE', 'SpO2'] }
		},
		refs: [ATS_ERS, PARECER]
	},
	{
		code: 'VOL-002',
		title: 'Frequência semanal alta — alerta de recuperação, não bloqueio',
		description:
			'Mais de 6 sessões por semana não caracteriza excesso por si só: a NSCA descreve treinamento resistido de 4 a 6 dias por semana para praticante avançado e reconhece rotinas com mais sessões, inclusive duas no mesmo dia. O que pesa é a distribuição de intensidade, o volume por grupamento muscular, a carga total e a recuperação. Sete dias seguidos de treino intenso sem recuperação adequada merece revisão. Exercício leve, mobilidade e atividade regenerativa não contam como sessão intensa. Em população especial, mais cautela diante de fadiga persistente, dor ou piora funcional.',
		severity: 'yellow',
		tags: [],
		dsl: { when: {}, forbid: { volume_above: { metric: 'sessions_per_week', value: 6 } } },
		refs: [
			'NSCA — Determination of Resistance Training Frequency (documento ainda não está na base)',
			PARECER
		]
	},
	{
		code: 'HTA-002',
		title: 'Hipertensão — bloqueio conservador acima de PSE 8',
		description:
			'Na escala de 0 a 10, PSE 5 a 6 é esforço moderado e 7 a 8 é vigoroso. Hipertensão estágio 1 ou 2, sozinha, não determina teto universal: o que decide é o controle pressórico, lesão de órgão-alvo, comorbidade, medicação e avaliação funcional. Faixa habitual de prescrição: 5 a 6, e 3 a 4 para sedentário, descondicionado ou com baixa tolerância. PSE 7 a 8 não se prescreve automaticamente, exige avaliação individual. Acima de 8 esta regra bloqueia a prescrição automática, como limite conservador do sistema, e não como contraindicação médica universal. PSE aceitável não substitui verificar a resposta pressórica.',
		severity: 'yellow',
		tags: ['hipertensao_estagio_1', 'hipertensao_estagio_2'],
		dsl: {
			when: { condition_tags_any: ['hipertensao_estagio_1', 'hipertensao_estagio_2'] },
			forbid: { intensity_above: { metric: 'rpe', value: 8 } }
		},
		refs: [`${ACSM10}, p. 491`, PARECER]
	},
	{
		code: 'OBE-001',
		title: 'Obesidade grau 3 — teto inicial de PSE 6, com progressão liberada',
		description:
			'Começar em intensidade leve a moderada, considerando aptidão cardiorrespiratória, limitação musculoesquelética, doenças associadas e tolerância individual. PSE 6 é teto operacional inicial do sistema, com reavaliação contínua, e não impede progressão quando ela for clinicamente justificada. A Diretriz Brasileira de Obesidade 2025 recomenda mudança de estilo de vida com atividade física (recomendação R8, grau I, nível de evidência A) e não estabelece prazo de oito semanas nem teto de PSE: o prazo que estava escrito aqui foi retirado por não existir na fonte.',
		severity: 'yellow',
		tags: ['obesidade_grau_3'],
		dsl: {
			when: { condition_tags_any: ['obesidade_grau_3'] },
			forbid: {
				intensity_above: { metric: 'rpe', value: 6 },
				exercise_patterns: ['\\bcorrida\\b', '\\bsalto\\b']
			},
			suggest_replacement: {
				corrida: ['caminhada', 'bicicleta horizontal', 'hidroginástica']
			}
		},
		refs: [OBESIDADE_2025, PARECER]
	},
	{
		code: 'HEP-001',
		title: 'Cirrose descompensada — sem prescrição automática',
		description:
			'Cirrose descompensada é a que tem ou teve complicação: ascite, encefalopatia, hemorragia varicosa. Exige avaliação clínica e plano individualizado antes de liberar treinamento. Ascite não controlada, encefalopatia ativa, sangramento recente ou instabilidade hemodinâmica suspendem a prescrição automática até avaliação especializada. Quando liberado, começa conservador, de preferência com supervisão, e só progride após estabilidade e reavaliação.',
		severity: 'red',
		tags: ['doenca_hepatica_descompensada'],
		dsl: {
			when: { condition_tags_any: ['doenca_hepatica_descompensada'] },
			require: {
				medical_clearance: true,
				monitoring: ['sinais de descompensação', 'fadiga', 'tolerância ao esforço']
			}
		},
		refs: [AASLD, PARECER]
	},
	{
		code: 'HEP-002',
		title: 'Cirrose compensada — aeróbio e resistido, de olho na sarcopenia',
		description:
			'Cirrose compensada é a que nunca teve evento de descompensação. Aeróbio é geralmente possível com progressão individualizada, e o treino resistido é recomendado para preservar força e massa muscular. A AASLD manda avaliar fragilidade e sarcopenia, combinar aeróbio e resistido e individualizar o programa, lembrando que os estudos disponíveis envolveram predominantemente pacientes bem compensados. Intensidade conforme capacidade funcional, com monitoramento de fadiga, tolerância, força e funcionalidade. Não existe teto numérico igual para compensada e descompensada: o estado clínico tem prioridade sobre o número.',
		severity: 'yellow',
		tags: ['doenca_hepatica_compensada'],
		dsl: {
			when: { condition_tags_any: ['doenca_hepatica_compensada'] },
			require: { monitoring: ['fadiga', 'força', 'funcionalidade'] }
		},
		refs: [AASLD, PARECER]
	},
	{
		code: 'LOMB-001',
		title: 'Dor lombar crônica — triagem de sinais de alerta antes de prescrever',
		description:
			'Antes da prescrição, investigar sinais de alerta: déficit neurológico progressivo, alteração urinária ou intestinal recente sugestiva de síndrome da cauda equina, anestesia em sela, suspeita de fratura, infecção ou neoplasia. Com qualquer um deles presente, não gerar prescrição e encaminhar para avaliação médica. Não existe fundamento para proibir universalmente flexão lombar, rotação de tronco, agachamento ou levantamento de carga: o que se evita é exposição abrupta a carga ou amplitude não tolerada, exercício que agrave sintoma neurológico de forma progressiva, e repouso prolongado como estratégia. A progressão se guia por incapacidade funcional, tolerância à carga, qualidade do movimento, medo de se movimentar e resposta nas 24 a 48 h seguintes. Não há teto único de PSE validado para dor lombar crônica.',
		severity: 'red',
		tags: ['dor_lombar_cronica'],
		dsl: {
			when: { condition_tags_any: ['dor_lombar_cronica'] },
			require: { monitoring: ['sinais de alerta', 'dor', 'resposta em 24 a 48 h'] }
		},
		refs: [OMS_LOMBAR, PARECER]
	}
];

/* ────────── regras que saem de cena ────────── */

const DESATIVAR = [
	{
		code: 'IDOSO-002',
		motivo:
			'Idade sozinha não define intensidade máxima. Aos 75+ a capacidade funcional varia demais entre pessoas, e na escala de 0 a 10 o valor 7 já é vigoroso, então usar 7 como teto universal por causa do aniversário não se sustenta. Quem decide é fragilidade, histórico de queda, mobilidade e estabilidade clínica, que já estão nos critérios de Fried e nas regras de idoso frágil.'
	}
];

/* ────────── execução ────────── */

const titulos = new Set(
	(await sql<Array<{ title: string }>>`SELECT title FROM knowledge_sources`).map((r) => r.title)
);
const PENDENTE = 'documento ainda não está na base';
const orfas = [...new Set(REGRAS.flatMap((r) => r.refs))]
	.filter((ref) => !ref.includes(PENDENTE) && ref !== PARECER)
	.filter((ref) => !titulos.has(ref.split(', p. ')[0]!));
if (orfas.length > 0) {
	console.error('FALHOU: citação sem fonte na base:');
	for (const o of orfas) console.error(`  ${o}`);
	await sql.end();
	process.exit(1);
}

console.log('━ ANTES');
for (const r of await sql`
	SELECT code, severity, active, title FROM clinical_rules
	WHERE code = ANY(${[...REGRAS.map((x) => x.code), ...DESATIVAR.map((x) => x.code)]})
	ORDER BY code`) {
	console.log(`  [${r.severity}${r.active ? '' : ', inativa'}] ${r.code} — ${r.title}`);
}

if (DRY) {
	console.log('\n--dry-run: nada gravado.');
	for (const t of TAGS) console.log(`  tag ${t.tag} → "${t.label}"`);
	for (const r of REGRAS) console.log(`  [${r.severity}] ${r.code} — ${r.title}`);
	for (const d of DESATIVAR) console.log(`  DESATIVA ${d.code}`);
	await sql.end();
	process.exit(0);
}

for (const t of TAGS) {
	await sql`
		INSERT INTO condition_taxonomy (tag, label, category)
		VALUES (${t.tag}, ${t.label}, ${t.category})
		ON CONFLICT (tag) DO UPDATE SET label = EXCLUDED.label`;
	console.log(`✓ tag ${t.tag}`);
}

for (const r of REGRAS) {
	await sql`
		INSERT INTO clinical_rules (code, title, description, condition_tags, rule_dsl, severity, source_refs, active)
		VALUES (
			${r.code}, ${r.title}, ${r.description}, ${sql.json(r.tags)}, ${sql.json(r.dsl)},
			${r.severity}::severity, ${sql.json(r.refs)}, true
		)
		ON CONFLICT (code) DO UPDATE SET
			title = EXCLUDED.title, description = EXCLUDED.description,
			condition_tags = EXCLUDED.condition_tags, rule_dsl = EXCLUDED.rule_dsl,
			severity = EXCLUDED.severity, source_refs = EXCLUDED.source_refs,
			active = true, version = clinical_rules.version + 1, updated_at = now()`;
	console.log(`✓ ${r.code}`);
}

for (const d of DESATIVAR) {
	// Desativa em vez de apagar: o histórico de quem recebeu a restrição
	// continua apontando pro código da regra.
	const r = await sql`
		UPDATE clinical_rules
		SET active = false, description = description || ' [INATIVA desde 04/12/2026] ' || ${d.motivo},
		    version = version + 1, updated_at = now()
		WHERE code = ${d.code} AND active`;
	console.log(r.count ? `✓ ${d.code} desativada` : `· ${d.code} já estava inativa`);
}

const ruins = await sql<Array<{ code: string; typ: string }>>`
	SELECT code, jsonb_typeof(rule_dsl) AS typ FROM clinical_rules
	WHERE code = ANY(${REGRAS.map((r) => r.code)}) AND jsonb_typeof(rule_dsl) <> 'object'`;
if (ruins.length > 0) {
	console.error(`\nFALHOU: ${ruins.map((r) => `${r.code}=${r.typ}`).join(', ')}`);
	await sql.end();
	process.exit(1);
}

console.log('\n━ DEPOIS');
for (const r of await sql`
	SELECT code, severity, active, title FROM clinical_rules
	WHERE code = ANY(${[...REGRAS.map((x) => x.code), ...DESATIVAR.map((x) => x.code)]})
	ORDER BY code`) {
	console.log(`  [${r.severity}${r.active ? '' : ', inativa'}] ${r.code} — ${r.title}`);
}
const [{ n }] = await sql<Array<{ n: number }>>`
	SELECT count(*)::int n FROM clinical_rules WHERE active`;
console.log(`\nregras ativas: ${n}`);
await sql.end();
