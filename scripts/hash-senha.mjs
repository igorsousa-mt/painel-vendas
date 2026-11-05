// Uso: npm run hash-senha -- "MinhaSenha"
import bcrypt from "bcryptjs";
const s = process.argv[2];
if (!s) { console.log('Uso: npm run hash-senha -- "MinhaSenha"'); process.exit(1); }
console.log(bcrypt.hashSync(s, 10));
