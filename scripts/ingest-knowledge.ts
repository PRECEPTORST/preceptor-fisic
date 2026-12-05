/**
 * Ingestão de documento na base de conhecimento (RAG).
 *
 * Até aqui existia script pra ingerir CATÁLOGO DE EXERCÍCIOS e nenhum pra
 * ingerir DIRETRIZ. Os 2.040 chunks das 49 fontes atuais entraram por um
 * caminho que não ficou no repositório, então subir material novo (HIV, LCA
 * 6-12 meses, ACC 2026) exigia refazer isso do zero toda vez.
 *
 * Uso:
 *   tsx scripts/ingest-knowledge.ts <arquivo> --title "..." [opções]
 *
 * Opções:
 *   --title <t>      obrigatório. Título que aparece na citação do plano.
 *   --org <o>        acsm|aha|ada|oms|esc|essa|sbc|sbd|sbmfe|ministerio_saude|outro
 *   --category <c>   diretriz_oficial|estudo_clinico|revisao_sistematica|posicionamento|guia_pratico
 *   --year <a>       ano da publicação
 *   --authors <a,b>  autores separados por vírgula
 *   --tags <a,b>     population_tags (tags da condition_taxonomy)
 *   --url <u>        link ou DOI da fonte
 *   --dry-run        extrai e fatia sem gravar nada nem gastar embedding
 *   --reingest       refaz os chunks de uma fonte já ingerida (mesmo arquivo)
 *   --colunas        PDF de duas colunas: indexa cada página nas duas leituras,
 *                    por coluna e na ordem original (artigo de revista)
 *   --resume         continua ingestão que caiu no meio, sem reembedar o que
 *                    já entrou (documento grande + erro da API de embedding)
 *
 * Formatos: .docx (mammoth), .pdf (pdfjs, com número de página), .txt/.md.
 *
 * Idempotente por arquivo: `knowledge_sources.file_hash` é UNIQUE sobre o
 * sha256 do arquivo, então rodar de novo não duplica fonte. Dentro da fonte,
 * `(source_id, content_hash)` também é UNIQUE, então chunk repetido é pulado.
 *
 * ATENÇÃO ao modelo de embedding: a base inteira foi embedada com
 * gemini-embedding-001 em 768 dimensões. Trocar o modelo aqui obriga a
 * re-embedar os 2.040 chunks, senão a busca compara vetores de espaços
 * diferentes e devolve lixo com cara de resultado.
 */
import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import postgres from 'postgres';
import { embed } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';

const EMBED_MODEL = process.env.AI_MODEL_EMBEDDING ?? 'gemini-embedding-001';
const EMBED_DIMS = 768;

/**
 * Alvo de ~4.000 caracteres por chunk. A base atual tem média de 5.900 e vai
 * de 960 a 13.680, então isto fica dentro da distribuição que o retrieval já
 * enfrenta, com margem pro teto de tokens do embedding. O corte respeita
 * parágrafo: cortar no meio de uma recomendação clínica é o que produz chunk
 * que cita intensidade sem dizer de qual condição.
 */
const CHUNK_ALVO = 4000;
const CHUNK_MIN = 700;

/**
 * Quanto do fim de um chunk é repetido no começo do seguinte.
 *
 * Sem isso, frase que cai em cima da emenda fica partida e some da busca: no
 * Malliaras, "performed with a resis" terminava um chunk e "tance equal to 3
 * times body weight" começava o outro, então procurar pelo número não achava
 * nada, mesmo com o texto inteiro gravado. 300 caracteres é cerca de duas
 * frases, o bastante pra fechar a emenda sem inchar a base.
 *
 * Vale só pra ingestão nova. Fonte já indexada continua como está até alguém
 * reingerir, e o custo de reingerir as 69 é embedding que não precisa gastar.
 */
const CHUNK_SOBREPOSICAO = 300;

type Opts = {
	title: string;
	org: string;
	category: string;
	year: number | null;
	authors: string[];
	tags: string[];
	url: string | null;
	dryRun: boolean;
	resume: boolean;
	/** Lê PDF de duas colunas coluna por coluna. Ver textoPorColuna. */
	colunas: boolean;
	reingest: boolean;
};

const ORGS = [
	'acsm',
	'aha',
	'ada',
	'oms',
	'esc',
	'essa',
	'sbc',
	'sbd',
	'sbmfe',
	'ministerio_saude',
	'outro'
];
const CATEGORIAS = [
	'diretriz_oficial',
	'estudo_clinico',
	'revisao_sistematica',
	'posicionamento',
	'guia_pratico'
];

function parseArgs(argv: string[]): { file: string; opts: Opts } {
	const file = argv[0];
	if (!file || file.startsWith('--')) {
		console.error('Uso: tsx scripts/ingest-knowledge.ts <arquivo> --title "..." [opções]');
		process.exit(1);
	}
	const get = (name: string): string | undefined => {
		const i = argv.indexOf(`--${name}`);
		return i >= 0 ? argv[i + 1] : undefined;
	};
	const has = (name: string) => argv.includes(`--${name}`);
	const lista = (v: string | undefined) =>
		(v ?? '')
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean);

	const title = get('title');
	if (!title) {
		console.error('--title é obrigatório: é o texto que aparece na citação dentro do plano.');
		process.exit(1);
	}
	const org = get('org') ?? 'outro';
	if (!ORGS.includes(org)) {
		console.error(`--org inválido: ${org}. Valores: ${ORGS.join(', ')}`);
		process.exit(1);
	}
	const category = get('category') ?? 'diretriz_oficial';
	if (!CATEGORIAS.includes(category)) {
		console.error(`--category inválida: ${category}. Valores: ${CATEGORIAS.join(', ')}`);
		process.exit(1);
	}
	const yearRaw = get('year');
	return {
		file,
		opts: {
			title,
			org,
			category,
			year: yearRaw ? Number(yearRaw) : null,
			authors: lista(get('authors')),
			tags: lista(get('tags')),
			url: get('url') ?? null,
			dryRun: has('dry-run'),
			reingest: has('reingest'),
			resume: has('resume'),
			colunas: has('colunas')
		}
	};
}

/** Trecho de texto com a página de onde saiu (null fora de PDF). */
type Trecho = { page: number | null; text: string };

type ItemPdf = { str?: string; transform?: number[]; width?: number };

/**
 * Texto de uma página de PDF em DUAS COLUNAS, lido coluna por coluna.
 *
 * O caminho normal junta os itens na ordem interna do PDF, que num artigo de
 * revista costuma pular de uma coluna pra outra no meio da frase. Foi o que
 * aconteceu com o Malliaras: a extração perdeu a frase do leg press a 3 vezes
 * o peso corporal e os números da aterrissagem, justamente a parte que
 * explica por que salto é outra categoria de carga.
 *
 * O corte é no meio da página: item cujo x fica à esquerda do meio vai pra
 * coluna da esquerda, o resto pra direita. Dentro de cada coluna, ordena de
 * cima pra baixo e da esquerda pra direita.
 *
 * Se uma das colunas ficar com menos de 15% do texto da página, trata como
 * página de coluna única e devolve na ordem original: título, tabela larga e
 * folha de rosto não têm duas colunas, e forçar o corte nelas embaralharia o
 * que hoje está certo.
 */
function textoPorColuna(items: ItemPdf[], view: number[]): string {
	const limpa = (s: string) => s.replace(/\s+/g, ' ').trim();
	const naOrdem = () => limpa(items.map((i) => i.str ?? '').join(' '));

	const x0 = view?.[0] ?? 0;
	const x1 = view?.[2] ?? 0;
	if (!x1 || x1 <= x0) return naOrdem();
	const meio = (x0 + x1) / 2;

	const comPos = items.filter((i) => (i.str ?? '').trim() && Array.isArray(i.transform));
	if (comPos.length === 0) return naOrdem();

	const esq: ItemPdf[] = [];
	const dir: ItemPdf[] = [];
	for (const i of comPos) ((i.transform![4] ?? 0) < meio ? esq : dir).push(i);

	const chars = (l: ItemPdf[]) => l.reduce((n, i) => n + (i.str ?? '').length, 0);
	const total = chars(comPos);
	const menor = Math.min(chars(esq), chars(dir));
	if (total === 0 || menor / total < 0.15) return naOrdem();

	// y cresce pra cima no PDF, então a leitura é do maior y pro menor. A
	// tolerância de 2 pt agrupa o que está na mesma linha e saiu em pedaços.
	const ordena = (l: ItemPdf[]) =>
		[...l].sort((a, b) => {
			const ay = a.transform![5] ?? 0;
			const by = b.transform![5] ?? 0;
			if (Math.abs(ay - by) > 2) return by - ay;
			return (a.transform![4] ?? 0) - (b.transform![4] ?? 0);
		});

	return limpa([...ordena(esq), ...ordena(dir)].map((i) => i.str ?? '').join(' '));
}

async function extrair(file: string): Promise<{ trechos: Trecho[]; pageCount: number | null }> {
	const ext = path.extname(file).toLowerCase();

	if (ext === '.docx') {
		const mammoth = await import('mammoth');
		const { value } = await mammoth.extractRawText({ path: file });
		return { trechos: [{ page: null, text: value }], pageCount: null };
	}

	if (ext === '.pdf') {
		// Build "legacy": o moderno depende de APIs de browser e quebra no Node.
		const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
		const doc = await pdfjs.getDocument({
			data: new Uint8Array(fs.readFileSync(file)),
			useSystemFonts: true
		}).promise;
		const trechos: Trecho[] = [];
		for (let p = 1; p <= doc.numPages; p++) {
			const page = await doc.getPage(p);
			const content = await page.getTextContent();
			const naOrdem = content.items
				.map((i: unknown) => (i as { str?: string }).str ?? '')
				.join(' ')
				.replace(/\s+/g, ' ')
				.trim();
			if (!opts.colunas) {
				if (naOrdem) trechos.push({ page: p, text: naOrdem });
				continue;
			}
			// Com --colunas, a página entra nas DUAS leituras quando elas diferem.
			// Medido no Malliaras: a leitura por coluna recupera a frase do leg
			// press a 3 vezes o peso corporal, que a ordem original perdia, e
			// perde "70% da contração voluntária máxima" e "every third day", que
			// a ordem original tinha. Nenhuma das duas contém a outra, porque
			// figura e tabela cortam o fluxo em lugares diferentes. Guardar as
			// duas custa chunk e resolve: a busca acha a frase em qualquer uma.
			const porColuna = textoPorColuna(content.items as ItemPdf[], page.view as number[]);
			if (porColuna) trechos.push({ page: p, text: porColuna });
			if (naOrdem && naOrdem !== porColuna) trechos.push({ page: p, text: naOrdem });
		}
		return { trechos, pageCount: doc.numPages };
	}

	if (ext === '.txt' || ext === '.md') {
		return { trechos: [{ page: null, text: fs.readFileSync(file, 'utf8') }], pageCount: null };
	}

	console.error(`Formato não suportado: ${ext}. Use .docx, .pdf, .txt ou .md.`);
	process.exit(1);
}

/**
 * Fatia respeitando parágrafo. Junta parágrafos até passar do alvo; parágrafo
 * sozinho maior que o alvo é quebrado por frase, e só então na força.
 */
function fatiar(trechos: Trecho[]): Trecho[] {
	const out: Trecho[] = [];

	for (const t of trechos) {
		const paragrafos = t.text
			.split(/\n{2,}|\r\n{2,}/)
			.map((p) => p.replace(/[ \t]+/g, ' ').trim())
			.filter(Boolean);

		let buf = '';
		const push = () => {
			const texto = buf.trim();
			if (texto) out.push({ page: t.page, text: texto });
			buf = '';
		};

		for (const p of paragrafos) {
			if (p.length > CHUNK_ALVO) {
				push();
				const frases = p.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [p];
				let sub = '';
				for (const f of frases) {
					if (sub.length + f.length > CHUNK_ALVO && sub) {
						out.push({ page: t.page, text: sub.trim() });
						sub = '';
					}
					// Frase única monstruosa (tabela virada em texto): corta na marra.
					if (f.length > CHUNK_ALVO) {
						for (let i = 0; i < f.length; i += CHUNK_ALVO)
							out.push({ page: t.page, text: f.slice(i, i + CHUNK_ALVO).trim() });
						continue;
					}
					sub += f;
				}
				if (sub.trim()) out.push({ page: t.page, text: sub.trim() });
				continue;
			}
			if (buf.length + p.length > CHUNK_ALVO) push();
			buf += (buf ? '\n\n' : '') + p;
		}
		push();
	}

	// Rabicho curto demais vira contexto sem sentido no retrieval: cola no
	// anterior da MESMA página.
	const juntos: Trecho[] = [];
	for (const c of out) {
		const anterior = juntos[juntos.length - 1];
		if (c.text.length < CHUNK_MIN && anterior && anterior.page === c.page) {
			anterior.text += '\n\n' + c.text;
			continue;
		}
		juntos.push({ ...c });
	}

	// Sobreposição: cada chunk começa repetindo o fim do anterior da MESMA
	// página, pra frase que cai na emenda aparecer inteira em algum lugar.
	// Ver CHUNK_SOBREPOSICAO.
	return juntos.map((c, i) => {
		const anterior = juntos[i - 1];
		if (!anterior || anterior.page !== c.page) return c;
		const cauda = anterior.text.slice(-CHUNK_SOBREPOSICAO);
		// Começa a cauda num limite de palavra, senão a emenda entra cortada e
		// o problema só muda de lugar.
		const corte = cauda.indexOf(' ');
		return { ...c, text: (corte >= 0 ? cauda.slice(corte + 1) : cauda) + ' ' + c.text };
	});
}

const google = createGoogleGenerativeAI({
	apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY!
});

async function embedar(texto: string): Promise<number[]> {
	let ultimo: unknown;
	for (let tentativa = 0; tentativa < 3; tentativa++) {
		try {
			const { embedding } = await embed({
				model: google.textEmbeddingModel(EMBED_MODEL),
				value: texto,
				abortSignal: AbortSignal.timeout(30_000),
				// RETRIEVAL_DOCUMENT, não RETRIEVAL_QUERY: é o lado do documento.
				// O rag.ts usa QUERY na busca, que é o par correto deste.
				providerOptions: {
					google: { outputDimensionality: EMBED_DIMS, taskType: 'RETRIEVAL_DOCUMENT' }
				}
			});
			return embedding;
		} catch (err) {
			ultimo = err;
			await new Promise((r) => setTimeout(r, 2000 * (tentativa + 1)));
		}
	}
	throw ultimo;
}

const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');

// ─────────────────────────────────────────────────────────────────────────────

const { file, opts } = parseArgs(process.argv.slice(2));
if (!fs.existsSync(file)) {
	console.error(`Arquivo não encontrado: ${file}`);
	process.exit(1);
}

const bytes = fs.readFileSync(file);
const fileHash = sha(bytes);

console.log(`arquivo   ${path.basename(file)} (${(bytes.length / 1024 / 1024).toFixed(2)} MB)`);
console.log(`hash      ${fileHash.slice(0, 16)}…`);

const { trechos, pageCount } = await extrair(file);
const chunks = fatiar(trechos);
const chars = chunks.reduce((n, c) => n + c.text.length, 0);

console.log(`título    ${opts.title}`);
console.log(`fonte     ${opts.org} · ${opts.category}${opts.year ? ` · ${opts.year}` : ''}`);
console.log(`tags      ${opts.tags.join(', ') || '(nenhuma)'}`);
console.log(`páginas   ${pageCount ?? 'n/a'}`);
console.log(`chunks    ${chunks.length} · ${chars.toLocaleString('pt-BR')} chars no total`);

if (chunks.length === 0) {
	console.error('\nNenhum texto extraído. PDF escaneado precisa de OCR antes.');
	process.exit(1);
}

console.log('\n── amostra do primeiro chunk ──');
console.log(chunks[0]!.text.slice(0, 400).replace(/\s+/g, ' ') + '…\n');

if (opts.dryRun) {
	console.log('--dry-run: nada foi gravado e nenhum embedding foi gasto.');
	process.exit(0);
}

const sql = postgres(process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL!, {
	prepare: false
});

const [existente] = await sql<Array<{ id: string; title: string }>>`
	SELECT id, title FROM knowledge_sources WHERE file_hash = ${fileHash}`;

if (existente && !opts.reingest && !opts.resume) {
	const [{ n }] = await sql<Array<{ n: number }>>`
		SELECT count(*)::int n FROM knowledge_chunks WHERE source_id = ${existente.id}`;
	console.log(`\nEsse arquivo já está na base como "${existente.title}" (${n} chunks).`);
	console.log('Use --reingest pra refazer os chunks, ou --resume pra continuar de onde parou.');
	await sql.end();
	process.exit(0);
}

let sourceId: string;
if (existente && opts.resume) {
	sourceId = existente.id;
	console.log(`\n--resume: continuando a fonte ${sourceId}`);
} else if (existente) {
	sourceId = existente.id;
	const r = await sql`DELETE FROM knowledge_chunks WHERE source_id = ${sourceId}`;
	console.log(`--reingest: ${r.count} chunks antigos apagados.`);
	await sql`UPDATE knowledge_sources SET last_reingested_at = now() WHERE id = ${sourceId}`;
} else {
	const [nova] = await sql<Array<{ id: string }>>`
		INSERT INTO knowledge_sources
			(title, authors, year, url, category, organization, population_tags, file_hash, page_count, language)
		VALUES (
			${opts.title}, ${sql.json(opts.authors)}, ${opts.year}, ${opts.url},
			${opts.category}::source_category, ${opts.org}::organization,
			${sql.json(opts.tags)}, ${fileHash}, ${pageCount}, 'pt-BR'
		) RETURNING id`;
	sourceId = nova!.id;
	console.log(`\nfonte criada: ${sourceId}`);
}

// Os que já estão lá. O ON CONFLICT abaixo já evitava duplicar, mas só DEPOIS
// de gastar o embedding: num documento de 230 chunks que caiu no chunk 180,
// isso é 180 chamadas pagas de novo.
const jaGravados = new Set(
	(
		await sql<Array<{ content_hash: string }>>`
			SELECT content_hash FROM knowledge_chunks WHERE source_id = ${sourceId}`
	).map((r) => r.content_hash)
);
if (jaGravados.size > 0) console.log(`${jaGravados.size} chunks já na base, serão pulados.`);

console.log(`embedando ${chunks.length} chunks (${EMBED_MODEL}, ${EMBED_DIMS}d)…`);

let gravados = 0;
let pulados = 0;
for (const [i, c] of chunks.entries()) {
	if (jaGravados.has(sha(c.text))) {
		pulados++;
		continue;
	}
	const embedding = await embedar(c.text);
	const r = await sql`
		INSERT INTO knowledge_chunks
			(source_id, page_number, chunk_index, content, content_hash, embedding, metadata, tokens)
		VALUES (
			${sourceId}, ${c.page}, ${i}, ${c.text}, ${sha(c.text)},
			${`[${embedding.join(',')}]`}::vector,
			${sql.json({ organization: opts.org, population_tags: opts.tags })},
			${Math.round(c.text.length / 4)}
		)
		ON CONFLICT (source_id, content_hash) DO NOTHING`;
	if (r.count > 0) gravados++;
	else pulados++;
	if ((i + 1) % 10 === 0 || i === chunks.length - 1)
		process.stdout.write(`\r  ${i + 1}/${chunks.length}`);
}

console.log(
	`\n\nOK — ${gravados} chunks gravados${pulados ? `, ${pulados} repetidos pulados` : ''}.`
);
const [tot] = await sql<Array<{ fontes: number; chunks: number }>>`
	SELECT (SELECT count(*)::int FROM knowledge_sources) fontes,
	       (SELECT count(*)::int FROM knowledge_chunks) chunks`;
console.log(`base agora: ${tot!.fontes} fontes · ${tot!.chunks} chunks.`);
await sql.end();
