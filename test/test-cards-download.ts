// Downloading the cards on an unreliable network: every attempt must end, and the next source must be tried.
import { deepStrictEqual, ok } from 'assert';
import { createServer, ServerResponse } from 'http';
import { AllCardsService } from '../src/public-api';

const FIRST = 'static.zerotoheroes.com';
const SECOND = 'static.firestoneapp.com';
const CARDS = JSON.stringify([{ id: 'EX1_001', dbfId: 1, name: 'Lightwarden é' }]);

// The loader's 15 s limit becomes 500 ms, and its 1 s pause 33 ms. Node's own HTTP timers keep the real clock.
const realSetTimeout = setTimeout;
(global as any).setTimeout = (callback: any, ms: number, ...args: any[]) =>
	realSetTimeout(callback, ms === 15_000 || ms === 1_000 ? ms / 30 : ms, ...args);
const wait = (ms: number) => new Promise((resolve) => realSetTimeout(resolve, ms));

type Handler = (response: ServerResponse, path: string) => void | Promise<void>;
const sendCards: Handler = (response) => void response.end(CARDS);
const neverAnswer: Handler = () => undefined;
const cutBody: Handler = (response) => {
	response.writeHead(200, { 'Content-Length': CARDS.length * 2 });
	response.write(CARDS.slice(0, 10));
	realSetTimeout(() => response.destroy(), 50);
};
const stallBody: Handler = (response) => void response.write(CARDS.slice(0, 10));
const slowBody: Handler = async (response) => {
	const bytes = Buffer.from(CARDS);
	const size = Math.ceil(bytes.length / 8);
	for (let i = 0; i < bytes.length; i += size) {
		response.write(bytes.slice(i, i + size));
		await wait(150);
	}
	response.end();
};
const forbidden: Handler = (response) => void response.writeHead(403).end('not here');
const onlyFor =
	(part: string, handler: Handler, others: Handler): Handler =>
	(response, path) =>
		(path.includes(part) ? handler : others)(response, path);

const run = async () => {
	let handlers: { [host: string]: Handler } = {};
	let requests: string[] = [];
	const server = createServer((request, response) => {
		const [, host, ...rest] = request.url.split('/');
		requests.push(`${host}/${rest.join('/')}`);
		handlers[host](response, rest.join('/'));
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
	const port = (server.address() as any).port;
	const realFetch = (global as any).fetch;
	(global as any).fetch = (url: string, options: any) =>
		realFetch(url.replace('https://', `http://127.0.0.1:${port}/`), options);

	const failures: string[] = [];
	const test = async (name: string, first: Handler, second: Handler, check: (names: string[]) => void) => {
		handlers = { [FIRST]: first, [SECOND]: second };
		requests = [];
		const service = new AllCardsService();
		try {
			const finished = await Promise.race([
				service.initializeCardsDb().then(() => true),
				wait(12_000).then(() => false),
			]);
			ok(finished, 'the download never ended');
			check(service.getCards().map((card) => card.name));
			process.stdout.write(`ok - ${name}\n`);
		} catch (e) {
			failures.push(name);
			process.stdout.write(`FAILED - ${name}: ${e.message.split('\n')[0]}\n`);
		}
	};
	const loaded = (names: string[]) => deepStrictEqual(names, ['Lightwarden é']);

	await test('healthy host: one request', sendCards, sendCards, (names) => {
		loaded(names);
		deepStrictEqual(requests.length, 1);
	});
	await test('silent first host: goes straight to the second', neverAnswer, sendCards, (names) => {
		loaded(names);
		deepStrictEqual(requests.length, 2);
	});
	await test('body cut on the first host', cutBody, sendCards, loaded);
	await test('body stalled on the first host', stallBody, sendCards, loaded);
	await test('slow body that keeps progressing', slowBody, neverAnswer, (names) => {
		loaded(names);
		deepStrictEqual(requests.length, 1);
	});
	await test(
		'full file refused: uses the copy without audio',
		onlyFor('no_audio', sendCards, forbidden),
		neverAnswer,
		(names) => {
			loaded(names);
			ok(requests.every((request) => request.startsWith(FIRST)));
		},
	);
	await test('full file cut: uses the split files', onlyFor('split', sendCards, cutBody), neverAnswer, (names) => {
		loaded(names);
		ok(requests.every((request) => request.startsWith(FIRST)));
	});
	await test('both hosts silent: ends without cards', neverAnswer, neverAnswer, (names) =>
		deepStrictEqual(names, []),
	);

	process.stdout.write(`${failures.length} failed\n`);
	process.exit(failures.length ? 1 : 0);
};

run();
