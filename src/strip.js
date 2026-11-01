// Expression bodies are huge and deeply nested. We never render them, so every
// `Expr` field is retyped as `bytes`: same wire format, no recursive parse.
export function stripExprs(protoText) {
  return protoText.replace(/^(\s*)(repeated\s+)?Expr\s+(\w+)\s*=\s*(\d+)/gm, "$1$2bytes $3 = $4");
}
