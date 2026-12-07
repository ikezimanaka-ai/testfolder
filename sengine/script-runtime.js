(function (global) {
  "use strict";

  class Lexer {
    constructor(source) { this.source = source; this.i = 0; this.line = 1; this.tokens = []; }
    tokenize() {
      const s = this.source;
      while (this.i < s.length) {
        const ch = s[this.i];
        if (/\s/.test(ch)) { if (ch === "\n") this.line++; this.i++; continue; }
        if (ch === "/" && s[this.i + 1] === "/") { while (this.i < s.length && s[this.i] !== "\n") this.i++; continue; }
        const line = this.line;
        if (ch === '"' || ch === "'") { this.tokens.push({ type: "literal", value: this._string(ch), line }); continue; }
        if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(s[this.i + 1]))) { this.tokens.push({ type: "literal", value: this._number(), line }); continue; }
        if (/[A-Za-z_$]/.test(ch)) { const start = this.i++; while (/[\w$]/.test(s[this.i] || "")) this.i++; this.tokens.push({ type: "id", value: s.slice(start, this.i), line }); continue; }
        const op = ["===", "!==", "==", "!=", "<=", ">=", "&&", "||", "+=", "-=", "*=", "/=", "++", "--"].find(x => s.startsWith(x, this.i));
        if (op) { this.tokens.push({ type: "op", value: op, line }); this.i += op.length; continue; }
        if ("{}(),;.+-*/%=<>![]".includes(ch)) { this.tokens.push({ type: "op", value: ch, line }); this.i++; continue; }
        throw new SyntaxError("Unexpected character '" + ch + "' at line " + line);
      }
      this.tokens.push({ type: "eof", value: "<eof>", line: this.line }); return this.tokens;
    }
    _string(quote) {
      this.i++; let out = "";
      while (this.i < this.source.length && this.source[this.i] !== quote) {
        let ch = this.source[this.i++];
        if (ch === "\\") { const next = this.source[this.i++]; out += ({ n: "\n", r: "\r", t: "\t" })[next] || next; }
        else { if (ch === "\n") this.line++; out += ch; }
      }
      if (this.source[this.i] !== quote) throw new SyntaxError("Unterminated string at line " + this.line);
      this.i++; return out;
    }
    _number() { const start = this.i; while (/[0-9.]/.test(this.source[this.i] || "")) this.i++; const n = Number(this.source.slice(start, this.i)); if (!Number.isFinite(n)) throw new SyntaxError("Invalid number at line " + this.line); return n; }
  }

  const PRECEDENCE = { "=": 1, "+=": 1, "-=": 1, "*=": 1, "/=": 1, "||": 2, "&&": 3, "==": 4, "===": 4, "!=": 4, "!==": 4, "<": 5, ">": 5, "<=": 5, ">=": 5, "+": 6, "-": 6, "*": 7, "/": 7, "%": 7 };
  class Parser {
    constructor(source) { this.tokens = new Lexer(source).tokenize(); this.i = 0; }
    peek(v) { return this.tokens[this.i].value === v; }
    take(v) { if (v && !this.peek(v)) this.fail("Expected '" + v + "'"); return this.tokens[this.i++]; }
    match(v) { if (this.peek(v)) { this.i++; return true; } return false; }
    fail(message) { throw new SyntaxError(message + " at line " + this.tokens[this.i].line); }
    parse() { const body = []; while (!this.peek("<eof>")) body.push(this.statement()); return body; }
    block() { this.take("{"); const body = []; while (!this.peek("}") && !this.peek("<eof>")) body.push(this.statement()); this.take("}"); return body; }
    statement() {
      const t = this.tokens[this.i];
      if (this.match(";")) return { type: "empty", line: t.line };
      if (this.peek("onStart") || this.peek("onCollision")) {
        const event = this.take().value; let params = [];
        if (this.match("(")) { while (!this.peek(")")) { params.push(this.take().value); if (!this.match(",")) break; } this.take(")"); }
        return { type: "event", event, params, body: this.block(), line: t.line };
      }
      if (this.peek("IF")) { this.take(); this.match("("); const test = this.expression(); this.match(")"); const yes = this.block(); let no = null; if (this.match("ELSE")) no = this.peek("IF") ? [this.statement()] : this.block(); return { type: "if", test, yes, no, line: t.line }; }
      if (this.peek("repeat")) { this.take(); this.take("("); const count = this.expression(); this.take(")"); return { type: "repeat", count, body: this.block(), line: t.line }; }
      if (this.peek("INFREPEAT")) { this.take(); return { type: "infrepeat", body: this.block(), line: t.line }; }
      if (this.peek("DO")) { this.take(); const body = this.block(); this.take("WHILE"); this.match("("); const test = this.expression(); this.match(")"); this.match(";"); return { type: "do", body, test, line: t.line }; }
      if (this.peek("break") || this.peek("continue")) { const kind = this.take().value; this.match(";"); return { type: kind, line: t.line }; }
      if (this.peek("return")) { this.take(); const value = this.peek(";") || this.peek("}") ? null : this.expression(); this.match(";"); return { type: "return", value, line: t.line }; }
      if (this.tokens[this.i].type === "id" && this.tokens[this.i + 1].value === "(" && this._functionAhead()) {
        const name = this.take().value; this.take("("); const params = []; while (!this.peek(")")) { params.push(this.take().value); if (!this.match(",")) break; } this.take(")"); return { type: "function", name, params, body: this.block(), line: t.line };
      }
      if (this.match("{") ) { this.i--; return { type: "block", body: this.block(), line: t.line }; }
      const awaited = this.peek("wait") && this.tokens[this.i + 1].value !== "(";
      if (awaited) this.take("wait");
      const expression = this.expression(); this.match(";"); return { type: "expression", expression, awaited, line: t.line };
    }
    _functionAhead() {
      let depth = 0;
      for (let j = this.i + 1; j < this.tokens.length; j++) {
        if (this.tokens[j].value === "(") depth++;
        if (this.tokens[j].value === ")" && --depth === 0) return this.tokens[j + 1].value === "{";
      }
      return false;
    }
    expression(min) {
      min = min || 0; let left = this.prefix();
      while (true) {
        if (this.match(".")) { left = { type: "member", object: left, property: { type: "literal", value: this.take().value } }; continue; }
        if (this.match("[")) { const property = this.expression(); this.take("]"); left = { type: "member", object: left, property }; continue; }
        if (this.match("(")) { const args = []; while (!this.peek(")")) { args.push(this.expression()); if (!this.match(",")) break; } this.take(")"); left = { type: "call", callee: left, args }; continue; }
        const op = this.tokens[this.i].value, prec = PRECEDENCE[op]; if (!prec || prec < min) break;
        this.i++; const right = this.expression(prec + (prec === 1 ? 0 : 1)); left = { type: "binary", op, left, right };
      }
      return left;
    }
    prefix() {
      const t = this.tokens[this.i++];
      if (t.value === "!" || t.value === "-" || t.value === "+") return { type: "unary", op: t.value, value: this.expression(8) };
      if (t.value === "wait") return { type: "waitExpr", value: this.expression(8) };
      if (t.value === "true" || t.value === "false" || t.value === "null") return { type: "literal", value: t.value === "true" ? true : t.value === "false" ? false : null };
      if (t.type === "literal") return { type: "literal", value: t.value };
      if (t.type === "id") return { type: "identifier", name: t.value };
      if (t.value === "(") { const e = this.expression(); this.take(")"); return e; }
      this.fail("Expected expression");
    }
  }

  class ScriptRuntime {
    constructor(engine) { this.engine = engine; this.functions = new Map(); this.tasks = new Set(); this.instructionLimit = 10000; }
    startObject(object) {
      if (!object.script) return;
      try {
        const ast = new Parser(object.script).parse();
        ast.filter(s => s.type === "function").forEach(s => this.functions.set(s.name, s));
        const events = ast.filter(s => s.type === "event");
        events.filter(s => s.event === "onStart").forEach(s => this.spawn(s.body, object, [], "onStart", s.line));
        object._collisionHandlers = events.filter(s => s.event === "onCollision");
      } catch (error) { this.report(error, object, "parse"); }
    }
    collision(object, target) {
      (object._collisionHandlers || []).forEach(handler => {
        const locals = Object.create(null);
        handler.params.forEach((name, index) => { locals[name] = index === 0 ? target : undefined; });
        this.spawn(handler.body, object, [target], "onCollision", handler.line, null, locals);
      });
    }
    spawn(body, owner, args, label, line, parent, locals) {
      const task = { owner, label, line, canceled: false, waiting: false, result: null, promise: null };
      if (owner) owner._tasks.add(task);
      this.tasks.add(task);
      task.promise = this.executeBlock(body, { owner, locals: locals || Object.create(null), args: args || [], task, loopDepth: 0, steps: 0 })
        .then(value => { task.result = value && value.type === "return" ? value.value : value; return task.result; })
        .catch(error => { task.error = error; if (!task.canceled) this.report(error, owner, label + (line ? ":" + line : "")); return null; })
        .finally(() => { this.tasks.delete(task); if (owner) owner._tasks.delete(task); });
      if (parent) parent.child = task;
      return task;
    }
    cancelOwner(owner) { Array.from(owner._tasks || []).forEach(task => { task.canceled = true; }); }
    report(error, owner, source) { const prefix = "[Script" + (source ? " " + source : "") + (owner && owner.name ? " on " + owner.name : "") + "] "; if (global.console) console.error(prefix + error.message, error); }
    async executeBlock(body, env) {
      let last = null;
      for (const stmt of body) {
        if (env.task.canceled) return null;
        if (++env.steps > this.instructionLimit) throw new Error("Instruction limit exceeded (possible loop without wait)");
        const signal = await this.execute(stmt, env); if (signal && signal.type !== "normal") return signal;
        if ((env.steps & 255) === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
      return last;
    }
    async execute(stmt, env) {
      switch (stmt.type) {
        case "empty": case "function": case "event": return null;
        case "block": return this.executeBlock(stmt.body, env);
        case "expression": { const value = await this.eval(stmt.expression, env); if (stmt.awaited && value && value.__task) { await value.__task.promise; env.steps = 0; if (value.__task.error) throw value.__task.error; } return null; }
        case "if": return await this.eval(stmt.test, env) ? this.executeBlock(stmt.yes, env) : stmt.no ? this.executeBlock(stmt.no, env) : null;
        case "repeat": {
          const count = Number(await this.eval(stmt.count, env));
          if (!Number.isFinite(count) || count < 0 || !Number.isInteger(count)) throw new Error("repeat count must be a non-negative integer");
          for (let i = 0; i < count; i++) { const s = await this.executeBlock(stmt.body, env); if (s && s.type === "break") break; if (s && s.type === "return") return s; if (s && s.type === "continue") continue; }
          return null;
        }
        case "infrepeat": while (!env.task.canceled) { const s = await this.executeBlock(stmt.body, env); if (s && s.type === "break") break; if (s && s.type === "return") return s; await new Promise(resolve => setTimeout(resolve, 0)); } return null;
        case "do": do { const s = await this.executeBlock(stmt.body, env); if (s && s.type === "break") break; if (s && s.type === "return") return s; if (s && s.type === "continue") continue; } while (await this.eval(stmt.test, env)); return null;
        case "break": case "continue": return { type: stmt.type };
        case "return": return { type: "return", value: stmt.value ? await this.eval(stmt.value, env) : null };
        default: throw new Error("Unsupported statement: " + stmt.type);
      }
    }
    async eval(node, env) {
      switch (node.type) {
        case "literal": return node.value;
        case "identifier": return this.getIdentifier(node.name, env);
        case "member": return (await this.eval(node.object, env))?.[await this.eval(node.property, env)];
        case "unary": { const v = await this.eval(node.value, env); return node.op === "!" ? !v : node.op === "-" ? -v : +v; }
        case "waitExpr": { const v = await this.eval(node.value, env); if (v && v.__task) { const result = await v.__task.promise; env.steps = 0; if (v.__task.error) throw v.__task.error; return result; } env.steps = 0; return await new Promise(resolve => setTimeout(() => resolve(null), Math.max(0, Number(v) || 0))); }
        case "binary": {
          if (["=", "+=", "-=", "*=", "/="].includes(node.op)) return this.assign(node, env);
          const a = await this.eval(node.left, env); if (node.op === "&&") return a && await this.eval(node.right, env); if (node.op === "||") return a || await this.eval(node.right, env);
          const b = await this.eval(node.right, env);
          switch (node.op) { case "+": return a + b; case "-": return a - b; case "*": return a * b; case "/": return a / b; case "%": return a % b; case "==": case "===": return a === b; case "!=": case "!==": return a !== b; case "<": return a < b; case ">": return a > b; case "<=": return a <= b; case ">=": return a >= b; default: throw new Error("Unknown operator " + node.op); }
        }
        case "call": return this.call(node, env);
        default: throw new Error("Unsupported expression: " + node.type);
      }
    }
    async assign(node, env) {
      const ref = await this.reference(node.left, env); const old = ref.get(); const right = await this.eval(node.right, env); const op = node.op;
      const value = op === "=" ? right : op === "+=" ? old + right : op === "-=" ? old - right : op === "*=" ? old * right : old / right;
      ref.set(value); return value;
    }
    async reference(node, env) {
      if (node.type === "identifier") return { get: () => this.getIdentifier(node.name, env), set: v => { if (node.name in env.locals) env.locals[node.name] = v; else if (env.owner && node.name === "self") throw new Error("Cannot assign self"); else env.locals[node.name] = v; } };
      if (node.type === "member") { const object = await this.eval(node.object, env), key = await this.eval(node.property, env); if (object == null) throw new Error("Cannot assign property of null"); return { get: () => object[key], set: v => { object[key] = v; } }; }
      throw new Error("Invalid assignment target");
    }
    getIdentifier(name, env) {
      if (name === "self") return env.owner;
      if (name === "dt") return this.engine.time.delta;
      if (name === "engine") return this.engine;
      if (name === "INPUT") return this.inputFacade();
      if (name === "system") return { log: (...args) => console.log(...args), error: (...args) => console.error(...args) };
      if (name === "move") return { x: amount => { env.owner.x += Number(amount) || 0; }, y: amount => { env.owner.y += Number(amount) || 0; } };
      if (name in env.locals) return env.locals[name];
      if (name in this.engine.values) return this.engine.values[name];
      if (name === "true") return true; if (name === "false") return false; if (name === "null") return null;
      return undefined;
    }
    inputFacade() {
      const input = this.engine.input;
      return { key: { isDown: code => input.isDown(code), onDown: (code, fn) => input.on("keyDown:" + code, fn), onUp: (code, fn) => input.on("keyUp:" + code, fn) }, mouse: { get x() { return input.mouse.x; }, get y() { return input.mouse.y; }, get deltaX() { return input.mouse.deltaX; }, get deltaY() { return input.mouse.deltaY; }, get left() { return input.buttons.has(0); }, get middle() { return input.buttons.has(1); }, get right() { return input.buttons.has(2); }, onDown: fn => input.on("mouseDown", fn), onUp: fn => input.on("mouseUp", fn), onMove: fn => input.on("mouseMove", fn) } };
    }
    async call(node, env) {
      const args = []; for (const arg of node.args) args.push(await this.eval(arg, env));
      const receiver = node.callee.type === "member" ? await this.eval(node.callee.object, env) : null;
      const key = node.callee.type === "member" ? await this.eval(node.callee.property, env) : null;
      if (receiver && typeof receiver[key] === "function") return receiver[key](...args);
      if (node.callee.type !== "identifier") throw new Error("Value is not callable");
      const name = node.callee.name;
      if (name === "wait") { env.steps = 0; return new Promise(resolve => setTimeout(resolve, Math.max(0, Number(args[0]) || 0))); }
      const fn = this.functions.get(name); if (!fn) throw new Error("Unknown function: " + name);
      const childLocals = Object.create(null); fn.params.forEach((p, i) => childLocals[p] = args[i]);
      const task = this.spawn(fn.body, env.owner, args, "function " + name, fn.line, env.task, childLocals);
      return { __task: task };
    }
  }

  global.ScriptRuntime = ScriptRuntime;
})(window);
