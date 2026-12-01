/** Reads an uploaded file for the API: spreadsheets and PDFs as base64, text files as text. */
export function readFile(file: File): Promise<{ content: string; encoding: 'text' | 'base64' }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const binary = /\.(xlsx?|pdf)$/i.test(file.name);
    reader.onload = () => {
      const result = String(reader.result);
      resolve(binary ? { content: result.slice(result.indexOf(',') + 1), encoding: 'base64' } : { content: result, encoding: 'text' });
    };
    reader.onerror = () => reject(new Error('The file could not be read.'));
    if (binary) reader.readAsDataURL(file); else reader.readAsText(file);
  });
}
