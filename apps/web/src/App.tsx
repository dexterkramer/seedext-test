import { applicationName } from '@seedext/contracts';

export function App() {
  return (
    <main>
      <h1>Seedext</h1>
      <p>Meeting review {applicationName.enum.web} app</p>
    </main>
  );
}
