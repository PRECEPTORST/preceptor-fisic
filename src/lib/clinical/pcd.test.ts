/**
 * PCD por tipo.
 *
 * Até 07/12/2026 existia uma tag só, `pcd`, e nenhuma regra. O guia dos
 * doutores é explícito que lesão medular, amputação, paralisia cerebral,
 * deficiência visual e intelectual não compartilham prescrição, então uma tag
 * única ou não serve pra ninguém ou é genérica demais pra proteger alguém.
 */
import { describe, it, expect } from 'vitest';
import { deriveTagsFromDiagnosisLabels } from './condition-tags';
import { cuidadosDoDia } from './cuidados-do-dia';

const tags = (l: string) => deriveTagsFromDiagnosisLabels([l]);

describe('derivação por tipo de deficiência', () => {
	it.each([
		['lesão medular T4 completa', 'lesao_medular'],
		['paraplegia por trauma', 'lesao_medular'],
		['tetraplegia C5', 'lesao_medular'],
		['amputação transtibial direita', 'amputacao_membro_inferior'],
		['amputação de membro inferior', 'amputacao_membro_inferior'],
		['paralisia cerebral espástica', 'paralisia_cerebral'],
		['deficiência visual congênita', 'deficiencia_visual'],
		['baixa visão', 'deficiencia_visual'],
		['deficiência intelectual leve', 'deficiencia_intelectual'],
		['síndrome de Down', 'sindrome_down']
	])('"%s" → %s', (label, esperado) => {
		expect(tags(label)).toContain(esperado);
	});

	it('todo tipo também recebe a tag guarda-chuva pcd', () => {
		for (const l of [
			'lesão medular T4',
			'amputação transtibial',
			'paralisia cerebral',
			'síndrome de Down'
		])
			expect(tags(l), l).toContain('pcd');
	});

	it('Down entra como subprotocolo da deficiência intelectual', () => {
		expect(tags('síndrome de Down')).toContain('deficiencia_intelectual');
	});
});

describe('nível da lesão medular — T6 é o corte da disreflexia', () => {
	it.each(['lesão medular C5', 'lesão medular T4 completa', 'lesão medular T6', 'tetraplegia'])(
		'"%s" é T6 ou acima',
		(l) => {
			expect(tags(l)).toContain('lesao_medular_t6_ou_acima');
		}
	);

	it.each(['lesão medular T10', 'lesão medular T12 incompleta', 'paraplegia L1'])(
		'"%s" NÃO é T6 ou acima',
		(l) => {
			expect(tags(l)).not.toContain('lesao_medular_t6_ou_acima');
		}
	);

	it('lesão sem nível escrito não vira T6 ou acima por suposição', () => {
		const t = tags('lesão medular');
		expect(t).toContain('lesao_medular');
		expect(t).not.toContain('lesao_medular_t6_ou_acima');
	});
});

describe('cuidados do dia por tipo', () => {
	it('lesão medular traz o gatilho de 20 mmHg da disreflexia', () => {
		const t = cuidadosDoDia(['lesao_medular'])
			.map((c) => c.alert_threshold)
			.join(' ');
		expect(t).toMatch(/20 mmHg/);
		expect(t).toMatch(/disreflexia|sentar ereto/i);
		expect(t).toMatch(/pele|press[ãa]o/i);
	});

	it('amputação traz pele do coto, prótese e marcha', () => {
		const t = cuidadosDoDia(['amputacao_membro_inferior'])
			.map((c) => c.parameter)
			.join(' ');
		expect(t).toMatch(/pr[óo]tese/i);
	});

	it('deficiência visual traz os sinais oculares de urgência', () => {
		const t = cuidadosDoDia(['deficiencia_visual'])
			.map((c) => c.alert_threshold)
			.join(' ');
		expect(t).toMatch(/cortina visual|perda visual s[úu]bita/i);
	});

	it('deficiência intelectual avisa pra não depender do relato verbal', () => {
		const t = cuidadosDoDia(['deficiencia_intelectual'])
			.map((c) => c.alert_threshold)
			.join(' ');
		expect(t).toMatch(/relato verbal/i);
	});

	it('qualquer PCD recebe o que adia a sessão', () => {
		const t = cuidadosDoDia(['pcd'])
			.map((c) => c.alert_threshold)
			.join(' ');
		expect(t).toMatch(/febre/i);
		expect(t).toMatch(/trombose/i);
	});
});
