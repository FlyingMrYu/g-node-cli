#!/usr/bin/env node
import inquirer from 'inquirer';
import fs from 'fs/promises';
import { spawn } from 'cross-spawn';
import chalk from 'chalk';

const IGNORE_DIRS = new Set(['node_modules', '.git']);

/** 包装 spawn 为 Promise，流式输出到当前进程，不缓冲 */
function spawnAsync(
	command: string,
	args: string[],
	options: { cwd?: string; shell?: boolean }
): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			...options,
			stdio: 'inherit',
			windowsHide: true,
		});
		child.on('error', (err) => reject(err));
		child.on('close', (code, signal) => {
			if (code === 0) resolve();
			else reject(new Error(`进程退出: code=${code}${signal ? ` signal=${signal}` : ''}`));
		});
	});
}

/** 使用 git archive + tar 拉取（管道流式，不缓冲大输出） */
function gitArchiveToDir(repoUrl: string, branch: string, targetDir: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const git = spawn('git', ['archive', '--remote=' + repoUrl, branch], {
			stdio: ['ignore', 'pipe', 'pipe'],
			windowsHide: true,
		});
		git.stderr?.pipe(process.stderr);

		const tar = spawn('tar', ['-x', '-C', targetDir], {
			stdio: [git.stdout!, 'inherit', 'inherit'],
			windowsHide: true,
		});

		const onError = (err: Error) => {
			git.kill('SIGTERM');
			tar.kill('SIGTERM');
			reject(err);
		};
		git.on('error', onError);
		tar.on('error', onError);

		tar.on('close', (code, signal) => {
			git.kill(code === 0 ? 'SIGTERM' : 'SIGKILL');
			if (code === 0) resolve();
			else reject(new Error(`拉取失败: code=${code}${signal ? ` signal=${signal}` : ''}`));
		});
	});
}

/** 规范化错误为 Error，便于统一输出 */
function toError(err: unknown): Error {
	if (err instanceof Error) return err;
	if (typeof err === 'string') return new Error(err);
	return new Error(String(err));
}

async function runCLI(): Promise<void> {
	try {
		console.log(chalk.cyanBright('🚀 启动脚手架...\n'));

		const answers = await inquirer.prompt([
			{
				type: 'list',
				name: 'template',
				message: '选择拉取的模板',
				choices: [
					{ name: 'web-template', value: 'web-template' },
					{ name: 'custom', value: 'custom' },
				],
			},
			{
				type: 'input',
				name: 'customTemplateUrl',
				message: '请输入自定义模板的 SSH 地址',
				validate: (input: string) => {
					const v = (input || '').trim();
					if (!v) return '请输入 SSH 地址';
					if (!/^git@[\w.-]+:[\w./-]+\.git$/i.test(v) && !v.includes(':'))
						return '请输入有效的 Git SSH 地址，例如 git@host:group/repo.git';
					return true;
				},
				when: (answers: Record<string, string>) => answers.template === 'custom',
			},
			{
				type: 'list',
				name: 'branch',
				message: '选择拉取的分支',
				choices: [
					{ name: 'ng-app-bridge-http', value: 'ng-app-bridge-http' },
					{ name: 'ng-loong', value: 'ng-loong' },
					{ name: 'master', value: 'master' },
					{ name: 'dev', value: 'dev' },
					{ name: 'custom', value: 'custom' },
				],
			},
			{
				type: 'input',
				name: 'customBranch',
				message: '请输入自定义分支',
				validate: (input: string) => ((input || '').trim() ? true : '请输入分支名'),
				when: (answers: Record<string, string>) => answers.branch === 'custom',
			},
		]);

		const branch =
			answers.branch === 'custom'
				? (answers.customBranch as string).trim()
				: (answers.branch as string);
		const repoUrl =
			answers.template === 'web-template'
				? 'git@gitlab.haochang.tv:web-frontend/web-template.git'
				: (answers.customTemplateUrl as string).trim();

		const currentDir = process.cwd();

		// 异步检查当前目录是否为空，避免阻塞
		const entries = await fs.readdir(currentDir, { withFileTypes: false }).catch((err) => {
			throw new Error(`无法读取当前目录: ${(err as Error).message}`);
		});
		const files = entries.filter((f) => !IGNORE_DIRS.has(f));
		if (files.length > 0) {
			const { confirm } = await inquirer.prompt([
				{
					type: 'confirm',
					name: 'confirm',
					message: '当前目录非空，继续可能覆盖文件，确认继续吗？',
					default: false,
				},
			]);
			if (!confirm) {
				console.log(chalk.yellow('取消操作'));
				process.exit(0);
			}
		}

		console.log(chalk.blueBright(`\n正在拉取模板(分支: ${branch}) ...`));
		await gitArchiveToDir(repoUrl, branch, currentDir);
		console.log(chalk.greenBright('\n✅ 模板拉取成功！'));

		const { installDeps } = await inquirer.prompt([
			{
				type: 'confirm',
				name: 'installDeps',
				message: '是否安装依赖？',
				default: true,
			},
		]);

		if (installDeps) {
			const { packageManager } = await inquirer.prompt([
				{
					type: 'list',
					name: 'packageManager',
					message: '选择包管理器安装依赖',
					choices: [
						{ name: 'npm', value: 'npm' },
						{ name: 'yarn', value: 'yarn' },
						{ name: 'pnpm', value: 'pnpm' },
					],
				},
			]);
			const isNpm = packageManager === 'npm';
			const args = isNpm || packageManager === 'pnpm' ? ['install'] : ['install'];
			console.log(chalk.blue('正在安装依赖...'));
			await spawnAsync(packageManager, args, { cwd: currentDir });
			console.log(chalk.green('✅ 依赖安装完成！'));
		}

		const { startProject } = await inquirer.prompt([
			{
				type: 'confirm',
				name: 'startProject',
				message: '是否启动项目？',
				default: false,
			},
		]);

		if (startProject) {
			const { packageManager } = await inquirer.prompt([
				{
					type: 'list',
					name: 'packageManager',
					message: '选择包管理器启动',
					choices: [
						{ name: 'npm', value: 'npm' },
						{ name: 'yarn', value: 'yarn' },
						{ name: 'pnpm', value: 'pnpm' },
					],
				},
			]);
			const isNpm = packageManager === 'npm';
			const args = isNpm || packageManager === 'pnpm' ? ['run', 'start'] : ['start'];
			const child = spawn(packageManager, args, {
				cwd: currentDir,
				stdio: 'inherit',
				shell: true,
				windowsHide: true,
			});
			child.on('error', (err) => {
				console.error(chalk.red('启动失败:'), err.message);
				process.exit(1);
			});
			console.log(chalk.cyanBright('\n🎉 项目已创建，开发服务器已在当前终端启动。'));
			// 不调用 exit：子进程在前台运行，由用户 Ctrl+C 结束
		} else {
			console.log(chalk.yellow('已跳过启动项目'));
			console.log(chalk.cyanBright('\n🎉 项目创建完成，可以开始开发啦！'));
			// 显式退出，避免 inquirer/stdin 导致进程挂起
			process.exit(0);
		}
	} catch (err) {
		const e = toError(err);
		console.error(chalk.red('\n❌ 执行失败:'), e.message);
		process.exit(1);
	}
}

process.on('uncaughtException', (err) => {
	console.error(chalk.red('\n❌ 未捕获异常:'), err instanceof Error ? err.message : err);
	process.exit(1);
});

process.on('unhandledRejection', (reason) => {
	console.error(chalk.red('\n❌ 未处理的 Promise 拒绝:'), reason instanceof Error ? reason.message : reason);
	process.exit(1);
});

runCLI();
