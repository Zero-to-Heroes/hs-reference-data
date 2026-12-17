// The cards file is large: limit the silence rather than the total time, so that slow connections can finish
const INACTIVITY_LIMIT_MS = 15_000;
/** Where the body can't be read piece by piece, we can't tell slow from stalled */
const UNTRACKED_BODY_LIMIT_MS = 120_000;

function partitionArray<T>(array: readonly T[], partitionSize: number): readonly T[][] {
	const workingCopy: T[] = [...array];
	const result: T[][] = [];
	while (workingCopy.length) {
		result.push(workingCopy.splice(0, partitionSize));
	}
	return result;
}

/**
 * Returns null when the host answered without a usable body (error status, or a body that was cut or stalled).
 * Throws when it never answered, as its other files would not load either.
 */
async function fetchText(request: string): Promise<string | null> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout>;
	let onInactive: (error: Error) => void;
	const inactive = new Promise<never>((_, reject) => (onInactive = reject));
	// Once the download is over, nobody waits for this anymore
	inactive.catch(() => null);
	const waitForActivity = (limitMs: number) => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			onInactive(new Error(`nothing received for ${limitMs} ms`));
			controller.abort();
		}, limitMs);
	};

	try {
		waitForActivity(INACTIVITY_LIMIT_MS);
		const response = await Promise.race([fetch(request, { signal: controller.signal }), inactive]);
		if (!response.ok) {
			console.warn('could not load cards', request, response.status);
			controller.abort();
			return null;
		}
		try {
			if (!response.body?.getReader) {
				waitForActivity(UNTRACKED_BODY_LIMIT_MS);
				return await Promise.race([response.text(), inactive]);
			}
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			const parts: string[] = [];
			while (true) {
				waitForActivity(INACTIVITY_LIMIT_MS);
				const { done, value } = await Promise.race([reader.read(), inactive]);
				if (done) {
					parts.push(decoder.decode());
					return parts.join('');
				}
				parts.push(decoder.decode(value, { stream: true }));
			}
		} catch (error) {
			console.warn('could not load cards, download interrupted', request, error?.message);
			return null;
		}
	} finally {
		clearTimeout(timer);
	}
}

export { fetchText, partitionArray };
