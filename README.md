<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/9da730c9-1e00-413c-b2e6-e520f8775cb0

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Como versionar

A versão exibida no app é gerada automaticamente a partir do Git:

- `MAJOR.MINOR` fica no `package.json` (hoje `2.0`).
- `PATCH` é o número de commits do repositório (`git rev-list --count HEAD`).
- O build mostra o hash curto do commit e a data de geração.

O arquivo `lib/version.ts` é gerado por `npm run version:sync` (e automaticamente antes de `npm run build`) — não edite esse arquivo à mão.

Para marcos manuais (releases), use:

```bash
npm version minor
git push --tags
```

