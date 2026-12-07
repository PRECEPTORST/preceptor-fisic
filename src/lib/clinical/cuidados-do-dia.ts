/**
 * Cuidados do dia: o que faz o personal adiar ou interromper a sessão.
 *
 * Veio de uma pergunta ao Jonas. O guia de HIV dos doutores lista febre,
 * infecção ativa e dor torácica como motivo de suspender a sessão, e nada
 * disso é condição crônica: é como a pessoa está HOJE. Perguntei se eles
 * queriam um campo pra registrar isso antes do treino, e a resposta foi:
 *
 *   "Ao gerar o treino, deixar como informações de cuidado. O personal que
 *    receber essa prescrição tem a responsabilidade de considerar isso ao
 *    monitorar o treino e de passar essa informação para o seu aluno."
 *
 * Ou seja, sem campo novo e sem o sistema perguntando nada ao aluno. O plano
 * sai com os critérios escritos, e quem aplica decide na hora.
 *
 * Por que isto é código e não só prompt: critério de suspensão que some
 * porque o modelo resolveu resumir é exatamente o tipo de falha silenciosa
 * que a gente vem tirando do sistema. O prompt pede, e esta função garante.
 * Mesma ideia do `ensureWarmup`.
 *
 * Cada item cita a fonte que o sustenta, e todas estão na base de
 * conhecimento. Nada aqui é número inventado.
 */

export type CuidadoDoDia = {
	/** Vira `monitoring_parameters[].parameter` no plano. */
	parameter: string;
	/** Quando verificar. Vira `frequency`. */
	frequency: string;
	/** O que faz adiar ou interromper. Vira `alert_threshold`. */
	alert_threshold: string;
	/** Título da fonte na base, pro doutor conseguir procurar. */
	fonte: string;
};

const ACSM10 = 'Diretrizes do ACSM — 10ª edição';
const GUIA_HIV = 'Guia de Prescrição de Exercício Físico para PVHIV — PreceptorFISIC (2026)';
const ADA_COLBERG =
	'Physical Activity/Exercise and Diabetes: A Position Statement of the American Diabetes Association (Colberg et al., 2016)';

/**
 * Vale pra qualquer aluno, com ou sem diagnóstico. São os sinais que mandam
 * parar na hora e encaminhar, independente do que o plano diga.
 */
export const CUIDADOS_GERAIS: CuidadoDoDia[] = [
	{
		parameter: 'Sinais de alarme durante a sessão',
		frequency: 'durante toda a sessão',
		alert_threshold:
			'Interromper na hora e encaminhar: dor no peito, falta de ar desproporcional ao esforço, tontura, desmaio ou quase desmaio, palpitação com mal-estar, palidez ou suor frio.',
		fonte: ACSM10
	}
];

/**
 * Por tag de condição. A chave é a tag canônica; o aluno recebe a união dos
 * cuidados de todas as tags que ele tem, sem repetir.
 */
export const CUIDADOS_POR_TAG: Record<string, CuidadoDoDia[]> = {
	hiv: [
		{
			parameter: 'Temperatura e sinais de infecção',
			frequency: 'antes de cada sessão',
			alert_threshold:
				'Não treinar e encaminhar: febre com comprometimento sistêmico, infecção aguda grave ou infecção oportunista ativa, vômito ou diarreia intensos, desidratação grave.',
			fonte: GUIA_HIV
		},
		{
			parameter: 'Sintomas cardiorrespiratórios e metabólicos',
			frequency: 'antes e durante a sessão',
			alert_threshold:
				'Suspender e encaminhar: dor torácica sugestiva de isquemia, síncope inexplicada, dispneia intensa em repouso, instabilidade hemodinâmica, arritmia sintomática, hipoglicemia sintomática ou hiperglicemia com sinais de descompensação.',
			fonte: GUIA_HIV
		}
	],
	diabetes_tipo_1: [
		{
			parameter: 'Glicemia capilar',
			frequency: 'antes de cada sessão',
			alert_threshold:
				'Abaixo de 100 mg/dL, oferecer carboidrato antes de começar. Hiperglicemia inexplicada a partir de 250 mg/dL pede teste de cetona.',
			fonte: ADA_COLBERG
		}
	],
	diabetes_tipo_2: [
		{
			parameter: 'Glicemia capilar',
			frequency: 'antes de cada sessão',
			alert_threshold: 'Abaixo de 100 mg/dL, oferecer carboidrato antes de começar.',
			fonte: ADA_COLBERG
		}
	],
	diabetes_descompensado: [
		{
			parameter: 'Glicemia capilar e cetona',
			frequency: 'antes de cada sessão',
			alert_threshold:
				'Cetona moderada ou alta: não treinar. Glicemia acima de 250 mg/dL: adiar o esforço intenso e manter leve a moderado, porque o esforço intenso pode agravar a hiperglicemia.',
			fonte: ADA_COLBERG
		}
	],
	dpoc_leve: [cuidadoSpO2()],
	dpoc_moderada: [cuidadoSpO2()],
	dpoc_grave: [cuidadoSpO2()],
	pos_covid_longo: [cuidadoSpO2()],
	// Guia de PCD dos doutores (2026), seção 3.3: o que adia a sessão vale pra
	// qualquer tipo de deficiência, e os protocolos por tipo somam a isto.
	pcd: [
		{
			parameter: 'Estado clínico no dia',
			frequency: 'antes de cada sessão',
			alert_threshold:
				'Adiar diante de febre com repercussão sistêmica, infecção grave, desidratação importante, descompensação metabólica, instabilidade cardiovascular, suspeita de trombose, lesão aguda incompatível com exercício ou alteração neurológica recente. Dor torácica sugestiva de isquemia, síncope, dispneia intensa em repouso e sinal neurológico agudo exigem avaliação urgente.',
			fonte:
				'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)'
		}
	],
	lesao_medular: [
		{
			parameter: 'Pressão arterial e sinais de disreflexia autonômica',
			frequency: 'antes e durante a sessão',
			alert_threshold:
				'Aumento súbito da PA sistólica acima de 20 mmHg em relação ao basal, sobretudo em T6 ou acima, com ou sem cefaleia, rubor ou sudorese: interromper, sentar ereto se possível, afrouxar compressões, medir PA e pulso a cada 1 a 2 min e acionar o protocolo de urgência. Não retomar a sessão sem avaliação.',
			fonte:
				'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)'
		},
		{
			parameter: 'Pele, pontos de apoio e temperatura',
			frequency: 'antes e depois da sessão',
			alert_threshold:
				'Lesão por pressão, vermelhidão que não some, ou alteração térmica importante: suspender a modalidade que comprime a região e avaliar alternativa. Adiar diante de hipotensão sintomática persistente, suspeita de fratura ou infecção sistêmica.',
			fonte:
				'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)'
		}
	],
	amputacao_membro_inferior: [
		{
			parameter: 'Pele do coto, prótese e marcha',
			frequency: 'antes e durante a sessão',
			alert_threshold:
				'Ferida, sangramento, falha protética, dor aguda ou instabilidade: interromper a modalidade. Ferida localizada pode impedir o apoio sem impedir outras modalidades. Adiar diante de infecção com repercussão clínica, suspeita de trombose ou complicação pós-operatória.',
			fonte:
				'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)'
		}
	],
	paralisia_cerebral: [
		{
			parameter: 'Qualidade do movimento, tônus e fadiga',
			frequency: 'durante a sessão',
			alert_threshold:
				'Execução que se deteriora, mesmo com a FC na meta, pede redução de carga. Interromper diante de crise convulsiva, dor aguda, perda súbita de controle motor ou dificuldade respiratória. Epilepsia controlada não impede exercício.',
			fonte:
				'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)'
		}
	],
	deficiencia_visual: [
		{
			parameter: 'Sintomas oculares e orientação no espaço',
			frequency: 'durante a sessão',
			alert_threshold:
				'Perda visual súbita, flashes novos, cortina visual ou dor ocular intensa: interromper e encaminhar com urgência. Adiar diante de alteração visual aguda ou restrição pós-operatória.',
			fonte:
				'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)'
		}
	],
	deficiencia_intelectual: [
		{
			parameter: 'Sinais observacionais de esforço',
			frequency: 'durante toda a sessão',
			alert_threshold:
				'Não depender só do relato verbal: observar respiração, palidez, desconforto, coordenação e mudança em relação ao comportamento habitual. Interromper diante de sofrimento físico ou perda de segurança. Usar PSE apenas se a escala for compreendida.',
			fonte:
				'Guia de Prescrição de Exercício Físico para Pessoas com Deficiência — PreceptorFISIC (2026)'
		}
	],
	dor_lombar_cronica: [
		{
			parameter: 'Sinais de alerta da lombar (red flags)',
			frequency: 'antes de iniciar o programa e a cada piora',
			alert_threshold:
				'Não treinar e encaminhar para avaliação médica diante de: déficit neurológico progressivo, alteração urinária ou intestinal recente, anestesia em sela, suspeita de fratura, infecção ou neoplasia. Dor que piora de forma progressiva com sintoma neurológico também interrompe o programa.',
			fonte:
				'WHO guideline for non-surgical management of chronic primary low back pain (2023), via parecer clínico PreceptorFISIC'
		},
		{
			parameter: 'Resposta da dor em 24 a 48 h',
			frequency: 'depois de cada progressão de carga',
			alert_threshold:
				'Piora que não volta ao basal em 24 a 48 h significa que a carga ou a amplitude passou do tolerado: regredir ao nível anterior. Repouso prolongado não é estratégia.',
			fonte:
				'WHO guideline for non-surgical management of chronic primary low back pain (2023), via parecer clínico PreceptorFISIC'
		}
	],
	doenca_hepatica_descompensada: [
		{
			parameter: 'Sinais de descompensação hepática',
			frequency: 'antes de cada sessão',
			alert_threshold:
				'Ascite não controlada, encefalopatia ativa, sangramento recente ou instabilidade hemodinâmica: não treinar, suspender a prescrição e encaminhar para avaliação especializada.',
			fonte:
				'Malnutrition, Frailty, and Sarcopenia in Patients With Cirrhosis: 2021 Practice Guidance by the AASLD (Lai et al., 2021)'
		}
	],
	hipertensao_nao_controlada: [
		{
			parameter: 'Pressão arterial de repouso',
			frequency: 'antes de cada sessão',
			alert_threshold:
				'Acima de 180/110 mmHg, não iniciar a sessão e encaminhar para avaliação médica.',
			fonte: 'ACC/AHA — Diretriz de Hipertensão'
		}
	],
	reabilitacao_cardiaca_internado: [
		{
			parameter: 'Frequência cardíaca e sintomas',
			frequency: 'durante toda a sessão',
			alert_threshold:
				'Teto de 120 bpm. Interromper com angina, dispneia acentuada, queda da pressão sistólica durante o esforço com aumento de carga, arritmia ou bloqueio.',
			fonte: ACSM10
		}
	],
	pos_transplante_cardiaco: [
		{
			parameter: 'Percepção de esforço e sinais de rejeição',
			frequency: 'antes e durante a sessão',
			alert_threshold:
				'Intensidade pela percepção, não pela frequência cardíaca. Suspender e encaminhar diante de queda súbita de tolerância ao esforço, febre, ganho rápido de peso ou edema novo.',
			fonte: ACSM10
		}
	],
	gestante_primeiro_trimestre: [cuidadoGestante()],
	gestante_segundo_trimestre: [cuidadoGestante()],
	gestante_terceiro_trimestre: [cuidadoGestante()],
	cancer_em_tratamento: [
		{
			parameter: 'Estado geral no dia do treino',
			frequency: 'antes de cada sessão',
			alert_threshold:
				'Adiar a sessão em dia de infusão com mal-estar, febre, vômito, sangramento ou fadiga incapacitante.',
			fonte: ACSM10
		}
	]
};

/**
 * Escada de SpO2, no lugar do corte seco em 88%.
 *
 * O parecer dos doutores (04/12/2026) aprovou 88% como gatilho conservador e
 * recusou tratá-lo como parada definitiva universal: a conduta muda conforme a
 * faixa e os sintomas, e quem tem hipoxemia basal ou oxigenoterapia tem meta
 * própria, definida pelo doutor.
 */
function cuidadoSpO2(): CuidadoDoDia {
	return {
		parameter: 'Saturação de oxigênio (SpO2)',
		frequency: 'antes e durante a sessão',
		alert_threshold:
			'90% ou mais, com aluno estável: manter como prescrito. Entre 88% e 89%: reduzir a intensidade e reavaliar sintomas e tendência. Abaixo de 88%: pausar o esforço, confirmar a leitura do oxímetro e avaliar a recuperação. Saturação persistentemente baixa ou com sintomas importantes: encerrar a sessão e encaminhar. Dor torácica, síncope, confusão ou desconforto respiratório intenso: interromper na hora e acionar atendimento. Quem tem hipoxemia basal ou oxigenoterapia prescrita segue a meta individual definida pelo doutor.',
		fonte:
			'An Official ATS/ERS Statement: Key Concepts and Advances in Pulmonary Rehabilitation (Spruit et al., 2013)'
	};
}

function cuidadoGestante(): CuidadoDoDia {
	return {
		parameter: 'Sinais obstétricos de interrupção',
		frequency: 'antes e durante a sessão',
		alert_threshold:
			'Parar e procurar atendimento: sangramento vaginal, perda de líquido, contração dolorosa regular, dor abdominal, dor de cabeça forte, alteração visual, dor na panturrilha ou inchaço assimétrico, falta de ar antes do esforço.',
		fonte:
			'ACOG Committee Opinion 804 — Physical Activity and Exercise During Pregnancy and the Postpartum Period (reafirmado 2024)'
	};
}

/** Os cuidados que valem pra este aluno, sem repetir parâmetro. */
export function cuidadosDoDia(conditionTags: string[]): CuidadoDoDia[] {
	const vistos = new Set<string>();
	const out: CuidadoDoDia[] = [];
	for (const c of [
		...CUIDADOS_GERAIS,
		...conditionTags.flatMap((t) => CUIDADOS_POR_TAG[t] ?? [])
	]) {
		const chave = c.parameter.toLowerCase();
		if (vistos.has(chave)) continue;
		vistos.add(chave);
		out.push(c);
	}
	return out;
}

/**
 * Garante que os cuidados estejam no monitoramento do plano.
 *
 * Não sobrescreve o que a IA escreveu: se ela já criou um parâmetro com o
 * mesmo nome, o dela fica e o nosso é descartado. O que a função impede é a
 * AUSÊNCIA, que é o caso em que o personal recebe o plano sem saber quando
 * não treinar.
 */
export function garanteCuidadosDoDia<
	T extends { parameter?: string; frequency?: string; alert_threshold?: string }
>(monitoring: T[], conditionTags: string[]): T[] {
	const existentes = new Set(
		(monitoring ?? []).map((m) => (m?.parameter ?? '').trim().toLowerCase()).filter(Boolean)
	);
	const faltando = cuidadosDoDia(conditionTags)
		.filter((c) => !existentes.has(c.parameter.toLowerCase()))
		.map(
			(c) =>
				({
					parameter: c.parameter,
					frequency: c.frequency,
					alert_threshold: c.alert_threshold,
					source_refs: [{ type: 'guideline', note: c.fonte }]
				}) as unknown as T
		);
	return [...(monitoring ?? []), ...faltando];
}
