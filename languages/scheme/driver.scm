;;; The driver of the Scheme package: the Scheme side of the two workers
;;; (languages/scheme/run.ts, lsp.ts). Chibi-Scheme loads it into an
;;; environment with (scheme small), (meta), (chibi ast) and (chibi), then the
;;; worker calls `pg-call` with one request string and gets one JSON string.
;;;
;;; A request is an operation character, then its text (one top-level form
;;; as the reader wrote it, or names, one per line):
;;;
;;;   r         a fresh program environment
;;;   e <form>  evaluate the form in it, capturing what it writes
;;;             -> {"out", "err", "value"?, "error"?, "exit"?}
;;;   s <form>  evaluate it silently (an import, a macro, a record type)
;;;             -> {} or {"error"}
;;;   a <form>  expand and analyse it without running it
;;;             -> {"unbound": [the global names it uses that nothing
;;;                defines]} or {"error"}
;;;   d <names> define each name as a placeholder, unless it is bound
;;;   x <form>  -> {"text"} the form with its macros expanded, or {"error"}
;;;
;;; Each program environment is made by `mutable-environment`, so a program
;;; that defines a name of the standard libraries shadows it for that
;;; environment only. `import` and `exit` are the driver's own, and the
;;; files a program opens are the module's in-memory ones.

(define unspecified (if #f #f))
(define exit-tag (list 'exit))
(define program-env #f)

(define (program-exit . code)
  (raise (list exit-tag (if (pair? code) (car code) #t))))

(define (new-program-env)
  (let ((env (mutable-environment '(scheme small))))
    (env-define! env 'exit program-exit)
    (env-define! env 'emergency-exit program-exit)
    env))

;; `import` of a program: the interpreter's own `import` binds to the
;; environment of the evaluation, which is not the program's.
(define (import-form? x)
  (and (pair? x) (eq? (car x) 'import) (list? x)))

(define (import! env form)
  (for-each
   (lambda (set)
     (let ((resolved (resolve-import set)))
       (if (not (pair? resolved))
           (error "couldn't find module" set))
       (let ((module (load-module (car resolved))))
         (if (not module)
             (error "couldn't find module" set))
         (%import env (module-env module) (cdr resolved) #f))))
   (cdr form))
  (env-define! env 'exit program-exit)
  (env-define! env 'emergency-exit program-exit))

(define (evaluate x env)
  (if (import-form? x)
      (begin (import! env x) unspecified)
      (eval x env)))

;;; Text

(define (written x)
  (let ((port (open-output-string)))
    (write x port)
    (get-output-string port)))

(define (ends-with-colon? s)
  (let ((n (string-length s)))
    (and (> n 0) (char=? (string-ref s (- n 1)) #\:))))

(define (join strings separator)
  (if (null? strings)
      ""
      (let loop ((rest (cdr strings)) (result (car strings)))
        (if (null? rest)
            result
            (loop (cdr rest) (string-append result separator (car rest)))))))

;; What the exception says, as the interpreter's own messages do: the message,
;; then its irritants as `write` shows them.
(define (describe e)
  (cond
   ((error-object? e)
    (let* ((message (error-object-message e))
           (text (if (string? message) message (written message)))
           (irritants (error-object-irritants e)))
      (if (null? irritants)
          text
          (string-append text (if (ends-with-colon? text) " " ": ")
                         (join (map written irritants) " ")))))
   (else (string-append "uncaught exception: " (written e)))))

;;; JSON

(define (json-string s)
  (let ((out (open-output-string)))
    (write-char #\" out)
    (string-for-each
     (lambda (c)
       (let ((n (char->integer c)))
         (cond
          ((char=? c #\") (write-string "\\\"" out))
          ((char=? c #\\) (write-string "\\\\" out))
          ((char=? c #\newline) (write-string "\\n" out))
          ((char=? c #\return) (write-string "\\r" out))
          ((char=? c #\tab) (write-string "\\t" out))
          ((< n 32)
           (write-string "\\u00" out)
           (write-string (if (< n 16) "0" "") out)
           (write-string (number->string n 16) out))
          (else (write-char c out)))))
     s)
    (write-char #\" out)
    (get-output-string out)))

;; fields: a list of (name . json-text)
(define (json-object fields)
  (string-append
   "{"
   (join (map (lambda (field)
                (string-append (json-string (car field)) ":" (cdr field)))
              fields)
         ",")
   "}"))

(define (error-answer message)
  (json-object (list (cons "error" (json-string message)))))

;;; Reading

(define (read-form text)
  (read (open-input-string text)))

;;; Operations

;; Runs `thunk`; its answer is {} or {"error"}.
(define (quietly thunk)
  (guard (e ((and (pair? e) (eq? (car e) exit-tag)) "{}")
            (#t (error-answer (describe e))))
    (parameterize ((current-output-port (open-output-string))
                   (current-error-port (open-output-string)))
      (thunk))
    "{}"))

(define (run-form text)
  (let ((out (open-output-string))
        (err (open-output-string))
        (value #f)
        (error #f)
        (code #f))
    (guard (e ((and (pair? e) (eq? (car e) exit-tag))
               (set! code (cadr e)))
              (#t (set! error (describe e))))
      (parameterize ((current-output-port out) (current-error-port err))
        (let ((result (evaluate (read-form text) program-env)))
          (if (not (eq? result unspecified))
              (set! value (written result))))))
    (json-object
     (append
      (list (cons "out" (json-string (get-output-string out)))
            (cons "err" (json-string (get-output-string err))))
      (if value (list (cons "value" (json-string value))) '())
      (if error (list (cons "error" (json-string error))) '())
      (if code
          (list (cons "exit"
                      (cond ((eq? code #t) "0")
                            ((eq? code #f) "1")
                            ((integer? code) (number->string code))
                            (else "0"))))
          '())))))

(define (declare-names text)
  (for-each
   (lambda (name)
     (let ((symbol (string->symbol name)))
       (if (not (env-cell program-env symbol))
           (env-define! program-env symbol #f))))
   (split-lines text))
  "{}")

;; The cell of a name that analysis met and nothing defines holds a value of
;; its own, which a variable cannot hold (the name would read as unbound), so
;; the driver keeps a cell that has it.
(define undefined-cell
  (let ((env (mutable-environment '(scheme small))))
    (analyze '(pg-sentinel) env)
    (env-cell env 'pg-sentinel)))

;; The names of the global variables an analysed form refers to that nothing
;; defines, once each, in order of appearance. The analysed form is a tree of
;; nodes (lambda, conditional, assignment, reference, sequence, literal) and
;; calls, which are lists; a reference to a local variable has the lambda that
;; binds it in its cell, a global's has the binding.
(define (unbound-names ast)
  (let ((found '()))
    (define (walk x)
      (cond
       ((lambda? x) (walk (lambda-body x)))
       ((cnd? x) (walk (cnd-test x)) (walk (cnd-pass x)) (walk (cnd-fail x)))
       ((set? x) (walk (set-var x)) (walk (set-value x)))
       ((ref? x)
        (let ((cell (ref-cell x)))
          (if (and (pair? cell)
                   (eq? (cdr cell) (cdr undefined-cell))
                   (not (memq (ref-name x) found)))
              (set! found (cons (ref-name x) found)))))
       ((seq? x) (for-each walk (seq-ls x)))
       ((pair? x) (for-each walk x))))
    (walk ast)
    (reverse found)))

(define (analyse-form text)
  (json-object
   (list (cons "unbound"
               (string-append
                "["
                (join (map (lambda (name) (json-string (symbol->string name)))
                           (unbound-names (analyze (read-form text) program-env)))
                      ",")
                "]")))))

(define (split-lines text)
  (let loop ((chars (string->list text)) (line '()) (lines '()))
    (cond
     ((null? chars)
      (reverse (if (null? line) lines (cons (list->string (reverse line)) lines))))
     ((char=? (car chars) #\newline)
      (loop (cdr chars) '()
            (if (null? line) lines (cons (list->string (reverse line)) lines))))
     (else (loop (cdr chars) (cons (car chars) line) lines)))))

;;; Printing a form over several lines

;; A list that does not fit breaks after its operator's first operand for the
;; forms with a body (`lambda`, `define`, ...: the body is indented by two),
;; and under that operand for a call. A list headed by a list breaks under its
;; head.
(define (pretty x width)
  (let ((out (open-output-string)))
    (define (newline-at column)
      (write-char #\newline out)
      (write-string (make-string column #\space) out))
    (let print ((x x) (column 0))
      (let ((flat (written x)))
        (cond
         ((or (not (list? x)) (null? x)
              (<= (+ column (string-length flat)) width))
          (write-string flat out))
         ((not (symbol? (car x)))
          (write-char #\( out)
          (print (car x) (+ column 1))
          (for-each (lambda (child)
                      (newline-at (+ column 1))
                      (print child (+ column 1)))
                    (cdr x))
          (write-char #\) out))
         (else
          (let* ((head (symbol->string (car x)))
                 (body? (memq (car x) '(lambda define set! let let* letrec
                                        letrec* begin if cond case do
                                        define-record-type guard)))
                 (open (+ column 1 (string-length head) 1)))
            (write-char #\( out)
            (write-string head out)
            (cond
             ((null? (cdr x)))
             (body?
              (write-char #\space out)
              (print (cadr x) open)
              (for-each (lambda (child)
                          (newline-at (+ column 2))
                          (print child (+ column 2)))
                        (cddr x)))
             (else
              (write-char #\space out)
              (print (cadr x) open)
              (for-each (lambda (child)
                          (newline-at open)
                          (print child open))
                        (cddr x))))
            (write-char #\) out))))))
    (get-output-string out)))

;; The analysed form, back as an expression: every macro expanded, in the
;; interpreter's core forms (`let` is a `lambda` applied). A top-level
;; `define` analyses to the `set!` that binds it, which is shown as written.
(define (expand-form text)
  (let* ((form (read-form text))
         (core (ast->sexp (analyze form program-env)))
         (shown (if (and (pair? form) (eq? (car form) 'define)
                         (pair? core) (eq? (car core) 'set!))
                    (cons 'define (cdr core))
                    core)))
    (json-object (list (cons "text" (json-string (pretty shown 72)))))))

(define (pg-call request)
  (let ((op (string-ref request 0))
        (text (substring request 1 (string-length request))))
    (guard (e (#t (error-answer (describe e))))
      (case op
        ((#\r) (set! program-env (new-program-env)) "{}")
        ((#\e) (run-form text))
        ((#\s) (quietly (lambda () (evaluate (read-form text) program-env))))
        ((#\a) (analyse-form text))
        ((#\d) (declare-names text))
        ((#\x) (expand-form text))
        (else (error-answer "unknown request"))))))

(set! program-env (new-program-env))
