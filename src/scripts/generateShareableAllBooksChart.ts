import '../config/loadEnv';
import { generateShareableReport } from './generateAllBooksChart';

async function main() {
  const outputPath = await generateShareableReport();

  console.log(`Reporte global compartible generado en: ${outputPath}`);
}

main().catch((error) => {
  console.error('Error al generar el reporte global compartible:', error);
  process.exit(1);
});
