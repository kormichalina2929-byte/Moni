/**
 * Создать аккаунт CRM из консоли — когда регистрация через сайт уже закрыта:
 *   npm run user:create -- alina@gmail.com --name Alina
 * Пароль генерируется случайный и печатается один раз. Свой пароль — через переменную:
 *   USER_PASSWORD='...' npm run user:create -- alina@gmail.com
 *
 * Забыли пароль — выдать новый (все сессии аккаунта при этом закрываются):
 *   npm run user:create -- alina@gmail.com --reset-password
 */
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { createDb } from '../src/lib/server/db-client.ts';
import { initializeUser } from '../src/lib/server/finance/defaults.ts';
import { hashPassword, passwordProblem } from '../src/lib/server/password.ts';

const args = process.argv.slice(2);
let email = '';
let name: string | null = null;
let reset = false;
for (let i = 0; i < args.length; i++) {
	const arg = args[i];
	if (arg === '--name') name = args[++i]?.trim().slice(0, 60) || null;
	else if (arg === '--reset-password') reset = true;
	else if (!arg.startsWith('--')) email = arg.trim().toLowerCase().slice(0, 200);
}

// та же проверка почты, что и в форме регистрации
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
	console.error('Укажи почту: npm run user:create -- alina@gmail.com --name Alina');
	process.exit(1);
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
	console.error('DATABASE_URL не задан. Скопируй .env.example в .env и вставь строку Neon.');
	process.exit(1);
}

const given = process.env.USER_PASSWORD;
// 18 символов base64url ≈ 108 бит случайности
const password = given || randomBytes(14).toString('base64url');
const weak = passwordProblem(password, email);
if (weak) {
	console.error(`USER_PASSWORD не подходит: ${weak}`);
	process.exit(1);
}

const db = createDb(databaseUrl);
try {
	const existing = await db.user.findUnique({ where: { email } });
	if (existing && !reset) {
		console.error(`${email} уже зарегистрирована. Новый пароль: добавь --reset-password`);
		process.exitCode = 1;
	} else if (existing) {
		await db.$transaction([
			db.user.update({
				where: { id: existing.id },
				data: { passwordHash: await hashPassword(password) }
			}),
			db.session.deleteMany({ where: { userId: existing.id } })
		]);
		console.log(`Пароль для ${email} заменён, все сессии закрыты.`);
		if (!given) console.log(`Новый пароль: ${password}`);
	} else {
		const user = await db.user.create({
			data: { email, name, passwordHash: await hashPassword(password) }
		});
		await initializeUser(db, user.id);
		console.log(`Аккаунт создан: ${email}${name ? ` (${name})` : ''}`);
		if (!given) console.log(`Пароль: ${password}`);
	}
} finally {
	await db.$disconnect();
}
