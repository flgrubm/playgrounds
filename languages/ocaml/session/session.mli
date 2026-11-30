(** One toplevel session: code run phrase by phrase, each answered with what
    the toplevel prints, the program's output, and errors and warnings with
    their places. *)

type kind = Error | Warning | Alert

type place = { line : int; column : int; end_line : int; end_column : int }
(** Lines from 1, columns from 0, in bytes of UTF-8, as the compiler counts
    them; the end is exclusive. *)

type diagnostic = { kind : kind; place : place option; message : string }
(** [place] is [None] where the compiler gives none. [message] is the
    compiler's, without its place: ["Error: Unbound value x"]. *)

type phrase = {
  place : place;
  printed : string;
      (** What the toplevel answers: ["val x : int = 42\n"], or
          ["Exception: Failure \"x\".\n"]. *)
  stdout : string;  (** What the phrase wrote to stdout. *)
  stderr : string;  (** And to stderr. *)
  diagnostics : diagnostic list;
  ok : bool;  (** It compiled, and ran without an exception. *)
}

val start : unit -> unit
(** Call once, after the toplevel is initialised: takes over the printing of
    errors and warnings, and remembers the empty environment for {!reset}. *)

val reset : unit -> unit
(** Back to the environment and warning settings {!start} saw, so that no run
    sees another's definitions. Weak type variables are named from ['_weak1]
    again: the toplevel's own counter never goes back. *)

val run :
  print:bool ->
  output:(unit -> string * string) ->
  on_phrase:(phrase -> unit) ->
  string ->
  unit
(** [run ~print ~output ~on_phrase code] parses [code] and runs it one
    structure item at a time, calling [on_phrase] after each. [print] says
    whether the toplevel prints values and types. [output ()] returns the stdout and
    the stderr written since its last call. A syntax error ends the run, after the
    phrases before it. *)
