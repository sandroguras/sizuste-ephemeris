// Benchmark-only Swiss satellite files. Never used to generate prototype data.
import { writeFileSync } from 'node:fs';
for (let i = 5; i <= 9; i++) {
	const name = 'sepm9' + i + '99.se1';
	const response = await fetch('https://raw.githubusercontent.com/aloistr/swisseph/master/ephe/sat/' + name);
	if (!response.ok) throw Error(String(response.status));
	const data = new Uint8Array(await response.arrayBuffer());
	writeFileSync('.cache/lab/' + name, data);
	console.log(name, data.length);
}
