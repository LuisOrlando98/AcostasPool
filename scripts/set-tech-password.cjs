/* eslint-disable @typescript-eslint/no-require-imports */
const readline = require("readline");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

function promptText(rl, question, { required = true } = {}) {
  return new Promise((resolve) => {
    const ask = () => {
      rl.question(`${question}: `, (raw) => {
        const value = raw.trim();
        if (required && !value) {
          console.log("Este campo es obligatorio.");
          ask();
          return;
        }
        resolve(value);
      });
    };
    ask();
  });
}

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    console.log("Resetear password de tecnico");
    console.log("----------------------------");

    const email = (await promptText(rl, "Email del tecnico")).toLowerCase();

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, email: true, fullName: true, role: true, isActive: true },
    });

    if (!user) {
      throw new Error(`No existe ningun usuario con email ${email}.`);
    }

    console.log(`Encontrado: ${user.fullName ?? "(sin nombre)"} — rol ${user.role}, activo: ${user.isActive}`);

    if (user.role !== "TECH") {
      const answer = await promptText(rl, `Este usuario tiene rol ${user.role}, no TECH. Continuar igual? (y/N)`, {
        required: false,
      });
      if (!["y", "yes", "s", "si"].includes(answer.toLowerCase())) {
        console.log("Sin cambios.");
        return;
      }
    }

    const password = await promptText(rl, "Nueva password (min 10 caracteres)");
    if (password.length < 10) {
      throw new Error("Password debe tener al menos 10 caracteres.");
    }
    const passwordConfirm = await promptText(rl, "Confirmar password");
    if (password !== passwordConfirm) {
      throw new Error("Las passwords no coinciden.");
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash, isActive: true },
      }),
      prisma.passwordResetToken.deleteMany({ where: { userId: user.id } }),
    ]);

    console.log(`Listo. Password actualizada y cuenta activada para ${user.email}.`);
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Error:", error.message ?? error);
  process.exit(1);
});
