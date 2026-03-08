#!/usr/bin/env node
import inquirer from 'inquirer';
import degit from 'degit';
import fs from 'fs';
import { exec } from 'child_process';
import chalk from 'chalk';

async function runCLI() {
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
				when: (answers: any) => answers.template === 'custom',
			},
			{
				type: 'list',
				name: 'branch',
				message: '选择拉取的分支',
				choices: [
					{ name: 'master', value: 'master' },
					{ name: 'dev', value: 'dev' },
					{ name: 'custom', value: 'custom' },
				],
			},
			{
				type: 'input',
				name: 'customBranch',
				message: '请输入自定义分支',
				when: (answers: any) => answers.branch === 'custom',
			},
		]);

		// 确定模板仓库和分支
		const branch = answers.branch === 'custom' ? answers.customBranch : answers.branch;
		const repoUrl = answers.template === 'web-template' ? `https://github.com/FlyingMrYu/react-gathers.git#${branch}` : `${answers.customTemplateUrl}#${branch}`;

		// 检查当前目录是否为空
		const currentDir = process.cwd();
		const files = fs.readdirSync(currentDir).filter((f) => !['node_modules', '.git'].includes(f));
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

		console.log(chalk.blueBright(`\n正在拉取模板: ${repoUrl} ...`));
		const emitter = degit(repoUrl, { force: true, cache: false });
		await emitter.clone(currentDir);
		console.log(chalk.greenBright('\n✅ 模板拉取成功！'));

		// 提示安装依赖
		const { installDeps } = await inquirer.prompt([
			{
				type: 'confirm',
				name: 'installDeps',
				message: '是否自动执行 npm install 安装依赖？',
				default: true,
			},
		]);

		if (installDeps) {
			console.log(chalk.blue('正在安装依赖...'));
			await new Promise<void>((resolve, reject) => {
				const child = exec('npm install', { cwd: currentDir }, (err) => {
					if (err) reject(err);
					else resolve();
				});
				child.stdout?.pipe(process.stdout);
				child.stderr?.pipe(process.stderr);
			});
			console.log(chalk.green('✅ 依赖安装完成！'));
		}

		console.log(chalk.cyanBright('\n🎉 项目创建完成，可以开始开发啦！'));
	} catch (error) {
		console.error(chalk.red('\n❌ 执行失败:'), error);
		process.exit(1);
	}
}

runCLI();
