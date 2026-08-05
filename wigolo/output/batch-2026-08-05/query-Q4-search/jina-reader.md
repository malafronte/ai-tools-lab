Title: pipe(2) man page

URL Source: https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0

Markdown Content:
[man page](https://manpage.me/) | [Documentation Library](https://manpage.me/docs/) | [Writing UNIX manpages](https://manpage.me/manuals-7)

* * *

PIPE(2)                    Linux Programmer's Manual                   PIPE(2)

[**NAME**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       pipe, pipe2 - create pipe

[**SYNOPSIS**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       **#include** <**unistd.h**>

       **int** **pipe(int** _pipefd_**[2]);**

       **#define** **_GNU_SOURCE**             /* See [feature_test_macros(7)](https://manpage.me/index.cgi?q=feature_test_macros&sektion=7&apropos=0&manpath=Debian+8.1.0) */
       **#include** <**fcntl.h**>              /* Obtain O_* constant definitions */
       **#include** <**unistd.h**>

       **int** **pipe2(int** _pipefd_**[2],** **int** _flags_**);**

[**DESCRIPTION**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       **pipe**() creates a pipe, a unidirectional data channel that can be used
       for interprocess communication.  The array _pipefd_ is used to return two
       file descriptors referring to the ends of the pipe.  _pipefd[0]_ refers
       to the read end of the pipe.  _pipefd[1]_ refers to the write end of the
       pipe.  Data written to the write end of the pipe is buffered by the
       kernel until it is read from the read end of the pipe.  For further
       details, see [**pipe**(7)](https://manpage.me/index.cgi?q=pipe&sektion=7&apropos=0&manpath=Debian+8.1.0).

       If _flags_ is 0, then **pipe2**() is the same as **pipe**().  The following
       values can be bitwise ORed in _flags_ to obtain different behavior:

       **O_CLOEXEC**
              Set the close-on-exec (**FD_CLOEXEC**) flag on the two new file
              descriptors.  See the description of the same flag in [**open**(2)](https://manpage.me/index.cgi?q=open&sektion=2&apropos=0&manpath=Debian+8.1.0)
              for reasons why this may be useful.

       **O_DIRECT** (since Linux 3.4)
              Create a pipe that performs I/O in "packet" mode.  Each [**write**(2)](https://manpage.me/index.cgi?q=write&sektion=2&apropos=0&manpath=Debian+8.1.0)
              to the pipe is dealt with as a separate packet, and [**read**(2)](https://manpage.me/index.cgi?q=read&sektion=2&apropos=0&manpath=Debian+8.1.0)s
              from the pipe will read one packet at a time.  Note the
              following points:

              *  Writes of greater than **PIPE_BUF** bytes (see [**pipe**(7)](https://manpage.me/index.cgi?q=pipe&sektion=7&apropos=0&manpath=Debian+8.1.0)) will be
                 split into multiple packets.  The constant **PIPE_BUF** is
                 defined in __limits.h__.

              *  If a [**read**(2)](https://manpage.me/index.cgi?q=read&sektion=2&apropos=0&manpath=Debian+8.1.0) specifies a buffer size that is smaller than the
                 next packet, then the requested number of bytes are read, and
                 the excess bytes in the packet are discarded.  Specifying a
                 buffer size of **PIPE_BUF** will be sufficient to read the
                 largest possible packets (see the previous point).

              *  Zero-length packets are not supported.  (A [**read**(2)](https://manpage.me/index.cgi?q=read&sektion=2&apropos=0&manpath=Debian+8.1.0) that
                 specifies a buffer size of zero is a no-op, and returns 0.)

              Older kernels that do not support this flag will indicate this
              via an **EINVAL** error.

       **O_NONBLOCK**
              Set the **O_NONBLOCK** file status flag on the two new open file
              descriptions.  Using this flag saves extra calls to [**fcntl**(2)](https://manpage.me/index.cgi?q=fcntl&sektion=2&apropos=0&manpath=Debian+8.1.0) to
              achieve the same result.

[**RETURN VALUE**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       On success, zero is returned.  On error, -1 is returned, and _errno_ is
       set appropriately.

[**ERRORS**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       **EFAULT** _pipefd_ is not valid.

       **EINVAL** (**pipe2**()) Invalid value in _flags_.

       **EMFILE** Too many file descriptors are in use by the process.

       **ENFILE** The system limit on the total number of open files has been
              reached.

[**VERSIONS**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       **pipe2**() was added to Linux in version 2.6.27; glibc support is
       available starting with version 2.9.

[**CONFORMING TO**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       **pipe**(): POSIX.1-2001.

       **pipe2**() is Linux-specific.

[**EXAMPLE**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       The following program creates a pipe, and then [**fork**(2)](https://manpage.me/index.cgi?q=fork&sektion=2&apropos=0&manpath=Debian+8.1.0)s to create a
       child process; the child inherits a duplicate set of file descriptors
       that refer to the same pipe.  After the [**fork**(2)](https://manpage.me/index.cgi?q=fork&sektion=2&apropos=0&manpath=Debian+8.1.0), each process closes
       the descriptors that it doesn't need for the pipe (see [**pipe**(7)](https://manpage.me/index.cgi?q=pipe&sektion=7&apropos=0&manpath=Debian+8.1.0)).  The
       parent then writes the string contained in the program's command-line
       argument to the pipe, and the child reads this string a byte at a time
       from the pipe and echoes it on standard output.

   **Program** **source**
       #include <sys/types.h>
       #include <sys/wait.h>
       #include <stdio.h>
       #include <stdlib.h>
       #include <unistd.h>
       #include <string.h>

       int
       main(int argc, char *argv[])
       {
           int pipefd[2];
           pid_t cpid;
           char buf;

           if (argc != 2) {
               fprintf(stderr, "Usage: %s <string>\n", argv[0]);
               exit(EXIT_FAILURE);
           }

           if (pipe(pipefd) == -1) {
               perror("pipe");
               exit(EXIT_FAILURE);
           }

           cpid = fork();
           if (cpid == -1) {
               perror("fork");
               exit(EXIT_FAILURE);
           }

           if (cpid == 0) {    /* Child reads from pipe */
               close(pipefd[1]);          /* Close unused write end */

               while (read(pipefd[0], &buf, 1) > 0)
                   write(STDOUT_FILENO, &buf, 1);

               write(STDOUT_FILENO, "\n", 1);
               close(pipefd[0]);
               _exit(EXIT_SUCCESS);

           } else {            /* Parent writes argv[1] to pipe */
               close(pipefd[0]);          /* Close unused read end */
               write(pipefd[1], argv[1], strlen(argv[1]));
               close(pipefd[1]);          /* Reader will see EOF */
               [wait(NULL)](https://manpage.me/index.cgi?q=wait&sektion=NULL&apropos=0&manpath=Debian+8.1.0);                /* Wait for child */
               exit(EXIT_SUCCESS);
           }
       }

[**SEE ALSO**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       [**fork**(2)](https://manpage.me/index.cgi?q=fork&sektion=2&apropos=0&manpath=Debian+8.1.0), [**read**(2)](https://manpage.me/index.cgi?q=read&sektion=2&apropos=0&manpath=Debian+8.1.0), [**socketpair**(2)](https://manpage.me/index.cgi?q=socketpair&sektion=2&apropos=0&manpath=Debian+8.1.0), [**write**(2)](https://manpage.me/index.cgi?q=write&sektion=2&apropos=0&manpath=Debian+8.1.0), [**popen**(3)](https://manpage.me/index.cgi?q=popen&sektion=3&apropos=0&manpath=Debian+8.1.0), [**pipe**(7)](https://manpage.me/index.cgi?q=pipe&sektion=7&apropos=0&manpath=Debian+8.1.0)

[**COLOPHON**](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#end)
       This page is part of release 3.74 of the Linux _man-pages_ project.  A
       description of the project, information about reporting bugs, and the
       latest version of this page, can be found at
       [http://www.kernel.org/doc/man-pages/.](http://www.kernel.org/doc/man-pages/)

Linux                             2014-07-08                           PIPE(2)
[](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0)

* * *

[NAME](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#NAME) | [SYNOPSIS](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#SYNOPSIS) | [DESCRIPTION](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#DESCRIPTION) | [RETURN VALUE](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#RETURN_VALUE) | [ERRORS](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#ERRORS) | [VERSIONS](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#VERSIONS) | [CONFORMING TO](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#CONFORMING_TO) | [EXAMPLE](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#EXAMPLE) | [SEE ALSO](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#SEE_ALSO) | [COLOPHON](https://manpage.me/index.cgi?q=pipe&sektion=2&apropos=0&manpath=Debian+8.1.0#COLOPHON)
permalink to the pipe command: [https://manpage.me/?pipe](https://manpage.me/?pipe)

 link by Name, Section, and OS version of this man page: [/?q=pipe&sektion=2&manpath=Debian+8.1.0](https://manpage.me/?q=pipe&sektion=2&manpath=Debian+8.1.0)

[man pages](https://manpage.me/) | [documentation library](https://manpage.me/docs/) | [Writing UNIX manpages](https://manpage.me/manuals-7)

* * *

[Privacy Policy](https://manpage.me/privacy-policy) ✶ [Cookie Policy](https://manpage.me/cookie-policy) ✶ [manpages@manpage.me](https://manpage.me/hostmaster.html) — 2026-8-5
