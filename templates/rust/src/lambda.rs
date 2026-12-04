// SPDX-License-Identifier: 0BSD
//! The untyped λ-calculus: parsing with positions, normal-order reduction,
//! de Bruijn form. The language of the Rust template.
//!
//! ```text
//! id = \x. x;
//! two = \f. \x. f (f x);
//! two id y
//! ```
//!
//! A document is definitions (`name = term;`) and one term to evaluate.
//! `λ` and `\` both start an abstraction; `--` starts a comment.

use std::collections::BTreeSet;

/// A range of the source in UTF-16 code units, as LSP and the editor count.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Span {
    pub from: usize,
    pub to: usize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Term {
    Var { name: String, span: Span },
    Lam { param: String, body: Box<Term>, span: Span },
    App { fun: Box<Term>, arg: Box<Term>, span: Span },
}

impl Term {
    pub fn span(&self) -> Span {
        match self {
            Term::Var { span, .. } | Term::Lam { span, .. } | Term::App { span, .. } => *span,
        }
    }

    fn with_span(self, span: Span) -> Term {
        match self {
            Term::Var { name, .. } => Term::Var { name, span },
            Term::Lam { param, body, .. } => Term::Lam { param, body, span },
            Term::App { fun, arg, .. } => Term::App { fun, arg, span },
        }
    }

    /// The direct subterms.
    pub fn children(&self) -> Vec<&Term> {
        match self {
            Term::Var { .. } => vec![],
            Term::Lam { body, .. } => vec![body],
            Term::App { fun, arg, .. } => vec![fun, arg],
        }
    }
}

#[derive(Clone, Debug)]
pub struct Definition {
    pub name: String,
    pub term: Term,
    pub span: Span,
}

#[derive(Clone, Debug, Default)]
pub struct Program {
    pub definitions: Vec<Definition>,
    pub main: Option<Term>,
}

impl Program {
    /// Every term of the program: the definitions', then the main one.
    pub fn terms(&self) -> impl Iterator<Item = &Term> {
        self.definitions.iter().map(|d| &d.term).chain(self.main.iter())
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ParseError {
    pub message: String,
    pub span: Span,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    Lambda,
    Dot,
    Open,
    Close,
    Equals,
    Semi,
    Name,
}

#[derive(Clone, Debug)]
struct Token {
    kind: Kind,
    text: String,
    span: Span,
}

fn is_name(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_' || c == '\''
}

fn tokenize(source: &str) -> Result<Vec<Token>, ParseError> {
    let chars: Vec<char> = source.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    let mut at = 0; // in UTF-16 units
    while let Some(&c) = chars.get(i) {
        let start = at;
        let kind = match c {
            '\\' | 'λ' => Some(Kind::Lambda),
            '.' => Some(Kind::Dot),
            '(' => Some(Kind::Open),
            ')' => Some(Kind::Close),
            '=' => Some(Kind::Equals),
            ';' => Some(Kind::Semi),
            _ => None,
        };
        if c.is_whitespace() {
            i += 1;
            at += c.len_utf16();
        } else if c == '-' && chars.get(i + 1) == Some(&'-') {
            while let Some(&c) = chars.get(i).filter(|&&c| c != '\n') {
                i += 1;
                at += c.len_utf16();
            }
        } else if let Some(kind) = kind {
            i += 1;
            at += c.len_utf16();
            let span = Span { from: start, to: at };
            tokens.push(Token { kind, text: c.to_string(), span });
        } else if is_name(c) {
            let mut text = String::new();
            while let Some(&c) = chars.get(i).filter(|&&c| is_name(c)) {
                text.push(c);
                i += 1;
                at += 1;
            }
            let span = Span { from: start, to: at };
            tokens.push(Token { kind: Kind::Name, text, span });
        } else {
            let span = Span { from: start, to: start + c.len_utf16() };
            return Err(ParseError { message: format!("unexpected character \"{c}\""), span });
        }
    }
    Ok(tokens)
}

struct Parser {
    tokens: Vec<Token>,
    at: usize,
    end: Span,
}

impl Parser {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.at)
    }

    fn kind_at(&self, offset: usize) -> Option<Kind> {
        self.tokens.get(self.at + offset).map(|t| t.kind)
    }

    fn error(&self, message: &str) -> ParseError {
        let span = self.peek().map_or(self.end, |t| t.span);
        ParseError { message: message.to_string(), span }
    }

    fn expect(&mut self, kind: Kind, what: &str) -> Result<Token, ParseError> {
        match self.peek() {
            Some(t) if t.kind == kind => {
                let t = t.clone();
                self.at += 1;
                Ok(t)
            }
            _ => Err(self.error(&format!("expected {what}"))),
        }
    }

    // term := λ name . term | application ; application := atom atom* ; atom := name | ( term )
    fn term(&mut self) -> Result<Term, ParseError> {
        if let Some(t) = self.peek().filter(|t| t.kind == Kind::Lambda) {
            let from = t.span.from;
            self.at += 1;
            let param = self.expect(Kind::Name, "a parameter after λ")?;
            self.expect(Kind::Dot, "a `.` after the parameter")?;
            let body = self.term()?;
            let span = Span { from, to: body.span().to };
            return Ok(Term::Lam { param: param.text, body: Box::new(body), span });
        }
        let mut left = self.atom()?;
        while let Some(next) = self.kind_at(0) {
            if !matches!(next, Kind::Name | Kind::Open | Kind::Lambda) {
                break;
            }
            if next == Kind::Name && self.kind_at(1) == Some(Kind::Equals) {
                break;
            }
            let right = if next == Kind::Lambda { self.term()? } else { self.atom()? };
            let span = Span { from: left.span().from, to: right.span().to };
            left = Term::App { fun: Box::new(left), arg: Box::new(right), span };
        }
        Ok(left)
    }

    fn atom(&mut self) -> Result<Term, ParseError> {
        match self.peek().cloned() {
            Some(t) if t.kind == Kind::Name => {
                self.at += 1;
                Ok(Term::Var { name: t.text, span: t.span })
            }
            Some(t) if t.kind == Kind::Open => {
                self.at += 1;
                let inner = self.term()?;
                let close = self.expect(Kind::Close, "a `)`")?;
                Ok(inner.with_span(Span { from: t.span.from, to: close.span.to }))
            }
            _ => Err(self.error("expected a term")),
        }
    }
}

pub fn parse(source: &str) -> Result<Program, ParseError> {
    let length = source.encode_utf16().count();
    let mut p = Parser {
        tokens: tokenize(source)?,
        at: 0,
        end: Span { from: length, to: length },
    };
    let mut program = Program::default();
    while let Some(t) = p.peek().cloned() {
        if t.kind == Kind::Name && p.kind_at(1) == Some(Kind::Equals) {
            p.at += 2;
            let term = p.term()?;
            let semi = p.expect(Kind::Semi, "a `;` after the definition")?;
            let span = Span { from: t.span.from, to: semi.span.to };
            program.definitions.push(Definition { name: t.text, term, span });
        } else {
            if program.main.is_some() {
                return Err(ParseError { message: "only one term to evaluate".into(), span: t.span });
            }
            program.main = Some(p.term()?);
        }
    }
    Ok(program)
}

/// Variables not bound by an abstraction or a definition.
pub fn unbound(program: &Program) -> Vec<(String, Span)> {
    fn walk(t: &Term, bound: &mut Vec<String>, defined: &BTreeSet<String>, out: &mut Vec<(String, Span)>) {
        match t {
            Term::Var { name, span } => {
                if !bound.contains(name) && !defined.contains(name) {
                    out.push((name.clone(), *span));
                }
            }
            Term::Lam { param, body, .. } => {
                bound.push(param.clone());
                walk(body, bound, defined, out);
                bound.pop();
            }
            Term::App { fun, arg, .. } => {
                walk(fun, bound, defined, out);
                walk(arg, bound, defined, out);
            }
        }
    }
    let mut out = Vec::new();
    let mut defined = BTreeSet::new();
    for d in &program.definitions {
        walk(&d.term, &mut Vec::new(), &defined, &mut out);
        defined.insert(d.name.clone());
    }
    if let Some(main) = &program.main {
        walk(main, &mut Vec::new(), &defined, &mut out);
    }
    out
}

pub fn show(t: &Term) -> String {
    match t {
        Term::Var { name, .. } => name.clone(),
        Term::Lam { param, body, .. } => format!("λ{param}. {}", show(body)),
        Term::App { fun, arg, .. } => {
            let fun = match **fun {
                Term::Lam { .. } => format!("({})", show(fun)),
                _ => show(fun),
            };
            let arg = match **arg {
                Term::Var { .. } => show(arg),
                _ => format!("({})", show(arg)),
            };
            format!("{fun} {arg}")
        }
    }
}

/// The de Bruijn form: bound variables as indices, free ones by name.
pub fn de_bruijn(t: &Term) -> String {
    fn go(t: &Term, scope: &mut Vec<String>) -> String {
        match t {
            Term::Var { name, .. } => match scope.iter().rposition(|n| n == name) {
                Some(i) => (scope.len() - 1 - i).to_string(),
                None => name.clone(),
            },
            Term::Lam { param, body, .. } => {
                scope.push(param.clone());
                let body = go(body, scope);
                scope.pop();
                format!("λ {body}")
            }
            Term::App { fun, arg, .. } => {
                let f = go(fun, scope);
                let a = go(arg, scope);
                let f = if matches!(**fun, Term::Lam { .. }) { format!("({f})") } else { f };
                let a = if matches!(**arg, Term::Var { .. }) { a } else { format!("({a})") };
                format!("{f} {a}")
            }
        }
    }
    go(t, &mut Vec::new())
}

const NOWHERE: Span = Span { from: 0, to: 0 };

fn free(t: &Term) -> BTreeSet<String> {
    match t {
        Term::Var { name, .. } => BTreeSet::from([name.clone()]),
        Term::Lam { param, body, .. } => {
            let mut s = free(body);
            s.remove(param);
            s
        }
        Term::App { fun, arg, .. } => free(fun).union(&free(arg)).cloned().collect(),
    }
}

/// `t[x := s]`, renaming binders to avoid capture.
fn substitute(t: &Term, x: &str, s: &Term) -> Term {
    match t {
        Term::Var { name, .. } => if name == x { s.clone() } else { t.clone() },
        Term::App { fun, arg, span } => Term::App {
            fun: Box::new(substitute(fun, x, s)),
            arg: Box::new(substitute(arg, x, s)),
            span: *span,
        },
        Term::Lam { param, .. } if param == x => t.clone(),
        Term::Lam { param, body, span } => {
            let fs = free(s);
            if !fs.contains(param) {
                let body = Box::new(substitute(body, x, s));
                return Term::Lam { param: param.clone(), body, span: *span };
            }
            let in_body = free(body);
            let mut fresh = format!("{param}'");
            while fs.contains(&fresh) || in_body.contains(&fresh) {
                fresh.push('\'');
            }
            let renamed = substitute(body, param, &Term::Var { name: fresh.clone(), span: NOWHERE });
            Term::Lam { param: fresh, body: Box::new(substitute(&renamed, x, s)), span: *span }
        }
    }
}

/// One normal-order step, or `None` at a normal form.
pub fn step(t: &Term) -> Option<Term> {
    match t {
        Term::App { fun, arg, span } => {
            if let Term::Lam { param, body, .. } = &**fun {
                return Some(substitute(body, param, arg));
            }
            if let Some(f) = step(fun) {
                return Some(Term::App { fun: Box::new(f), arg: arg.clone(), span: *span });
            }
            step(arg).map(|a| Term::App { fun: fun.clone(), arg: Box::new(a), span: *span })
        }
        Term::Lam { param, body, span } => {
            step(body).map(|b| Term::Lam { param: param.clone(), body: Box::new(b), span: *span })
        }
        Term::Var { .. } => None,
    }
}

/// The main term with the definitions substituted in, last first.
pub fn expand(program: &Program) -> Option<Term> {
    let mut t = program.main.clone()?;
    for d in program.definitions.iter().rev() {
        t = substitute(&t, &d.name, &d.term);
    }
    Some(t)
}

/// The smallest subterm containing `from..to`.
pub fn at(t: &Term, from: usize, to: usize) -> Option<&Term> {
    let span = t.span();
    if from < span.from || to > span.to {
        return None;
    }
    t.children().into_iter().find_map(|c| at(c, from, to)).or(Some(t))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn normal(source: &str) -> String {
        let mut t = expand(&parse(source).unwrap()).unwrap();
        while let Some(next) = step(&t) {
            t = next;
        }
        show(&t)
    }

    #[test]
    fn church_two_of_identity_is_identity() {
        assert_eq!(normal("id = \\x. x;\ntwo = \\f. \\x. f (f x);\ntwo id"), "λx. x");
    }

    #[test]
    fn substitution_avoids_capture() {
        assert_eq!(normal("(\\x. \\y. x) y"), "λy'. y");
    }

    #[test]
    fn de_bruijn_indices() {
        let p = parse("\\f. \\x. f (f x)").unwrap();
        assert_eq!(de_bruijn(p.main.as_ref().unwrap()), "λ λ 1 (1 0)");
    }

    #[test]
    fn spans_count_utf16_units() {
        // 𝕏 is two UTF-16 units: the comment and the newline end at 6.
        let e = parse("-- 𝕏\n𝕏").unwrap_err();
        assert_eq!(e.span, Span { from: 6, to: 8 });
        let p = parse("λx. x").unwrap();
        assert_eq!(p.main.unwrap().span(), Span { from: 0, to: 5 });
    }

    #[test]
    fn errors_point_at_the_token() {
        let e = parse("\\x x").unwrap_err();
        assert_eq!(e.message, "expected a `.` after the parameter");
        assert_eq!(e.span, Span { from: 3, to: 4 });
    }

    #[test]
    fn free_variables_are_reported() {
        let p = parse("id = \\x. x;\nid y").unwrap();
        assert_eq!(unbound(&p), vec![("y".to_string(), Span { from: 15, to: 16 })]);
    }
}
