/**
 * PCD deixa de ser uma tag só e ganha protocolo por tipo.
 *
 * Base: Guia de Prescrição de Exercício Físico para Pessoas com Deficiência,
 * PreceptorFISIC (2026), recebido em 07/12/2026 e já ingerido. Ele responde
 * exatamente o que estava travado desde outubro, e vem com uma seção 9
 * escrita pro sistema.
 *
 * ── Duas coisas do guia que mudam como eu escrevo regra ────────────────────
 *
 * 1. Ele manda classificar cada regra em diretriz específica, consenso,
 *    extrapolação ou critério operacional, e vincular fonte e seção. Toda
 *    descrição aqui termina com essa classificação, porque o doutor precisa
 *    saber se está lendo recomendação publicada ou síntese operacional.
 *
 * 2. "O diagnóstico isolado não determina contraindicação nem dose." O guia
 *    repete isso em quase todo tipo: espasticidade não contraindica força,
 *    epilepsia controlada não impede exercício, deficiência visual não
 *    restringe esforço por si, Down não proíbe força. Então quase nada aqui
 *    bloqueia exercício; o que entra é monitoramento e controle de
 *    intensidade, que é onde o risco real está.
 *
 * ── A regra mais importante ────────────────────────────────────────────────
 *
 * Lesão medular T6 ou acima: não prescrever por frequência cardíaca. O guia é
 * literal, "bloquear FC máxima estimada pela idade como padrão", porque o
 * controle autonômico está alterado e a conta por idade não vale. Mesmo
 * mecanismo do betabloqueador, da fibrilação atrial e do pós-transplante.
 *
 * E a disreflexia autonômica tem gatilho numérico: aumento súbito da PA
 * sistólica acima de 20 mmHg em relação ao basal, com ou sem cefaleia, rubor
 * ou sudorese. Interromper, sentar ereto, afrouxar compressões, medir PA a
 * cada 1 a 2 min e acionar urgência. Não retomar sem avaliação.
 *
 * Idempotente. Uso: tsx scripts/regras-pcd-por-tipo.ts [--dry-run]
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import postgres from 'postgres';
import type { RuleDSL } from '../src/lib/server/db/schema';

const DRY = process.argv.includes('--dry-run');
const sql = postgres(process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!, {
	prepare: false
});

const GUIA =
	'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)';

const TAGS = [
	{ tag: 'lesao_medular', label: 'Lesão medular', category: 'deficiencia' },
	{
		tag: 'lesao_medular_t6_ou_acima',
		label: 'Lesão medular T6 ou acima',
		category: 'deficiencia'
	},
	{
		tag: 'amputacao_membro_inferior',
		label: 'Amputação de membro inferior',
		category: 'deficiencia'
	},
	{ tag: 'paralisia_cerebral', label: 'Paralisia cerebral', category: 'deficiencia' },
	{ tag: 'deficiencia_visual', label: 'Deficiência visual', category: 'deficiencia' },
	{ tag: 'deficiencia_intelectual', label: 'Deficiência intelectual', category: 'deficiencia' },
	{ tag: 'sindrome_down', label: 'Síndrome de Down', category: 'deficiencia' }
];

type Regra = {
	code: string;
	title: string;
	description: string;
	severity: 'red' | 'yellow' | 'green';
	tags: string[];
	dsl: RuleDSL;
};

const REGRAS: Regra[] = [
	{
		code: 'PCD-001',
		title: 'Pessoa com deficiência — triagem antes de prescrever',
		description:
			'Registrar etiologia, estabilidade clínica, medicamentos, comorbidades, capacidade de transferência, controle postural, mobilidade, integridade da pele, equipamentos auxiliares, comunicação, histórico de quedas e resposta ao esforço. Não presumir incapacidade a partir do diagnóstico: ele não determina contraindicação nem dose. Dado essencial ausente gera avaliação profissional, não liberação automática. Classificação: critério operacional (guia PreceptorFISIC 2026, seções 3 e 9).',
		severity: 'yellow',
		tags: ['pcd'],
		dsl: {
			when: { condition_tags_any: ['pcd'] },
			require: { monitoring: ['sintomas', 'pele', 'equilíbrio'] }
		}
	},
	{
		code: 'LM-001',
		title: 'Lesão medular T6 ou acima — não prescrever intensidade por frequência cardíaca',
		description:
			'Em T6 ou acima, e em disfunção autonômica de qualquer nível, bloquear a frequência cardíaca máxima estimada pela idade como padrão: o controle autonômico está alterado e a conta por idade não representa o esforço. Usar potência ou carga externa calibrada, PSE individualizada e, quando houver, teste específico. Abaixo de T6, a FC vale apenas se a resposta estiver preservada. Classificação: diretriz específica (guia PreceptorFISIC 2026, seção 5.1, apoiada em Martin Ginis et al., 2018 e Krassioukov et al., 2021).',
		severity: 'red',
		tags: ['lesao_medular_t6_ou_acima'],
		dsl: {
			when: { condition_tags_any: ['lesao_medular_t6_ou_acima'] },
			forbid: { intensity_prescribed_by_hr: true },
			require: { monitoring: ['PSE', 'carga externa'] }
		}
	},
	{
		code: 'LM-002',
		title: 'Lesão medular — pressão arterial, pele e temperatura em toda sessão',
		description:
			'Monitorar pressão arterial, sintomas, temperatura, pele e pontos de apoio. Disreflexia autonômica: suspeitar diante de aumento súbito da PA sistólica acima de 20 mmHg em relação ao basal, sobretudo em T6 ou acima, com ou sem cefaleia, rubor ou sudorese. Interromper, sentar ereto se possível, afrouxar compressões, medir PA e pulso a cada 1 a 2 min e acionar o protocolo de urgência. Não retomar a sessão sem avaliação. Adiar diante de disreflexia ativa, hipotensão sintomática persistente, alteração térmica importante, suspeita de fratura ou infecção sistêmica. Classificação: diretriz específica para o gatilho de 20 mmHg (Krassioukov et al., 2021); o restante é critério operacional.',
		severity: 'red',
		tags: ['lesao_medular'],
		dsl: {
			when: { condition_tags_any: ['lesao_medular'] },
			require: { monitoring: ['pressão arterial', 'pele', 'temperatura'] }
		}
	},
	{
		code: 'LM-003',
		title: 'Lesão medular — sem sobrecarga de ombro e sem impacto em osso frágil',
		description:
			'Evitar compressão excessiva, calor intenso, sobrecarga repetitiva de ombros e impacto em segmentos com fragilidade óssea. O ombro é a articulação que faz transferência e propulsão o dia inteiro, então volume alto de empurrar e puxar acima da cabeça compete com a função. Suspender modalidade que comprima lesão por pressão e avaliar alternativa. Classificação: consenso (guia PreceptorFISIC 2026, seção 5.1).',
		severity: 'yellow',
		tags: ['lesao_medular'],
		dsl: {
			when: { condition_tags_any: ['lesao_medular'] },
			forbid: {
				exercise_patterns: [
					'\\bsalto',
					'\\bsaltado',
					'\\bplyo',
					'pliometr',
					'desenvolvimento\\s*(?:de\\s*)?ombro',
					'eleva[çc][ãa]o\\s*lateral',
					'\\bcorrida\\b'
				]
			},
			suggest_replacement: {
				'desenvolvimento ombro': [
					'remada sentada com amplitude controlada',
					'puxada frontal com pegada neutra'
				],
				salto: ['ergômetro de braços', 'resistência adaptada em cadeira travada']
			}
		}
	},
	{
		code: 'AMP-001',
		title: 'Amputação de membro inferior — pele, prótese e carga no lado contralateral',
		description:
			'Inspecionar pele, dor, estabilidade protética e marcha. Interromper a modalidade diante de ferida, sangramento, falha protética, dor aguda ou instabilidade. Evitar atrito, impacto sem adaptação, prótese mal ajustada e sobrecarga do lado contralateral. Ferida localizada pode impedir o apoio sem impedir outras modalidades avaliadas. A velocidade de marcha não corresponde à mesma intensidade relativa de quem não tem amputação. Adiar diante de infecção com repercussão clínica, suspeita de trombose, complicação pós-operatória ou dor intensa. Classificação: consenso (guia PreceptorFISIC 2026, seção 5.2, apoiada na VA/DoD 2024).',
		severity: 'yellow',
		tags: ['amputacao_membro_inferior'],
		dsl: {
			when: { condition_tags_any: ['amputacao_membro_inferior'] },
			require: { monitoring: ['pele', 'prótese', 'marcha'] },
			forbid: { exercise_patterns: ['\\bsalto', '\\bplyo', 'pliometr', 'corrida\\s*intensa'] }
		}
	},
	{
		code: 'PC-001',
		title: 'Paralisia cerebral — qualidade do movimento manda mais que a frequência cardíaca',
		description:
			'Monitorar dor, fadiga, tônus, postura, pele e equilíbrio. Reduzir a carga quando a execução se deteriorar, mesmo com a FC dentro da meta: qualidade motora é critério de parada de série. Evitar mobilização forçada, dor, posição articular instável e carga que prejudique o controle motor. Espasticidade isolada não contraindica treino de força. Interromper diante de crise convulsiva, dor aguda, perda súbita de controle motor ou dificuldade respiratória. Epilepsia controlada não impede exercício automaticamente. Classificação: diretriz específica (Verschuren et al., 2016, via guia PreceptorFISIC 2026, seção 5.3).',
		severity: 'yellow',
		tags: ['paralisia_cerebral'],
		dsl: {
			when: { condition_tags_any: ['paralisia_cerebral'] },
			require: { monitoring: ['qualidade do movimento', 'tônus', 'fadiga'] }
		}
	},
	{
		code: 'DV-001',
		title: 'Deficiência visual — ambiente previsível e sinal ocular de urgência',
		description:
			'Familiarizar com o ambiente, manter a disposição dos equipamentos, usar instrução verbal e tátil consentida, contraste e guia quando necessário. Evitar obstáculo e mudança inesperada no espaço. Interromper e encaminhar com urgência diante de perda visual súbita, flashes novos, cortina visual ou dor ocular intensa. Restrição a esforço intenso, Valsalva ou inversão depende de avaliação oftalmológica, e não da deficiência visual em si: esta regra não limita intensidade. Classificação: critério operacional (guia PreceptorFISIC 2026, seção 5.4).',
		severity: 'yellow',
		tags: ['deficiencia_visual'],
		dsl: {
			when: { condition_tags_any: ['deficiencia_visual'] },
			require: { monitoring: ['orientação espacial', 'equilíbrio', 'sintomas oculares'] }
		}
	},
	{
		code: 'DI-001',
		title: 'Deficiência intelectual — PSE só se for compreendida',
		description:
			'Usar PSE apenas se a pessoa compreender a escala. Caso contrário, carga externa individualizada, sinais observacionais e supervisão proporcional. Não depender exclusivamente do relato verbal de sintomas: monitorar respiração, palidez, desconforto, coordenação e mudança em relação ao comportamento habitual. Instrução concreta, demonstração, rotina previsível e recurso visual. Evitar tarefa complexa sem familiarização e progressão sem domínio técnico. Classificação: consenso (ACSM expert consensus, Ptomey et al., 2025, via guia PreceptorFISIC 2026, seção 5.5).',
		severity: 'yellow',
		tags: ['deficiencia_intelectual'],
		dsl: {
			when: { condition_tags_any: ['deficiencia_intelectual'] },
			require: { monitoring: ['sinais observacionais', 'coordenação', 'respiração'] }
		}
	},
	{
		code: 'DOWN-001',
		title: 'Síndrome de Down — sem forçar cervical, e FC por idade não vale como padrão',
		description:
			'Investigar cardiopatia, hipotonia, frouxidão ligamentar, resposta cronotrópica e sintoma de comprometimento cervical. A resposta cronotrópica pode estar reduzida, então zona calculada pela idade não serve como padrão. Evitar hiperextensão forçada e atividade de risco cervical quando houver suspeita ou diagnóstico de instabilidade atlantoaxial. Priorizar alinhamento, estabilidade articular, demonstração e suporte individual. Não proibir treino de força pelo diagnóstico isolado. Classificação: consenso (Ptomey et al., 2025, via guia PreceptorFISIC 2026, seção 5.6).',
		severity: 'yellow',
		tags: ['sindrome_down'],
		dsl: {
			when: { condition_tags_any: ['sindrome_down'] },
			forbid: {
				intensity_prescribed_by_hr: true,
				exercise_patterns: [
					'ponte\\s*de\\s*pesco[çc]o',
					'rolamento',
					'parada\\s*de\\s*cabe[çc]a',
					'invers[ãa]o',
					'hiperextens[ãa]o\\s*cervical',
					'flex[ãa]o\\s*cervical\\s*(?:for[çc]ada|m[aá]xima)'
				]
			},
			require: { monitoring: ['PSE', 'alinhamento cervical'] }
		}
	}
];

/* ────────── execução ────────── */

const titulos = new Set(
	(await sql<Array<{ title: string }>>`SELECT title FROM knowledge_sources`).map((r) => r.title)
);
if (!titulos.has(GUIA)) {
	console.error(`FALHOU: "${GUIA}" não está na base`);
	await sql.end();
	process.exit(1);
}

console.log('━ ANTES');
const [{ antes }] = await sql<Array<{ antes: number }>>`
	SELECT count(*)::int antes FROM clinical_rules WHERE active`;
console.log(`  ${antes} regras ativas`);
for (const r of await sql`
	SELECT code, title FROM clinical_rules WHERE code = ANY(${REGRAS.map((x) => x.code)}) ORDER BY code`)
	console.log(`  já existe: ${r.code} — ${r.title}`);

if (DRY) {
	console.log('\n--dry-run: nada gravado. Entrariam:');
	for (const t of TAGS) console.log(`  tag ${t.tag} — ${t.label}`);
	for (const r of REGRAS) {
		console.log(`\n  [${r.severity.toUpperCase()}] ${r.code} — ${r.title}`);
		console.log(`      tags: ${r.tags.join(', ')}`);
		console.log(`      dsl:  ${JSON.stringify(r.dsl)}`);
	}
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
			${r.severity}::severity, ${sql.json([GUIA])}, true
		)
		ON CONFLICT (code) DO UPDATE SET
			title = EXCLUDED.title, description = EXCLUDED.description,
			condition_tags = EXCLUDED.condition_tags, rule_dsl = EXCLUDED.rule_dsl,
			severity = EXCLUDED.severity, source_refs = EXCLUDED.source_refs,
			active = true, version = clinical_rules.version + 1, updated_at = now()`;
	console.log(`✓ ${r.code}`);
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
	SELECT code, severity, title FROM clinical_rules
	WHERE code = ANY(${REGRAS.map((x) => x.code)}) AND active ORDER BY code`)
	console.log(`  [${r.severity}] ${r.code} — ${r.title}`);
const [{ depois }] = await sql<Array<{ depois: number }>>`
	SELECT count(*)::int depois FROM clinical_rules WHERE active`;
console.log(`\nregras ativas: ${depois}`);
await sql.end();
