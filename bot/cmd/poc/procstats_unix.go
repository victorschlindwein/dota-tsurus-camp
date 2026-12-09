//go:build unix

package main

import (
	"syscall"
	"time"
)

// cpuTimes returns user and system CPU time consumed by this process and the
// peak resident set size in KiB (Linux reports ru_maxrss in KiB).
func cpuTimes() (user, sys time.Duration, maxRSSKiB int64, ok bool) {
	var ru syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &ru); err != nil {
		return 0, 0, 0, false
	}
	user = time.Duration(ru.Utime.Nano())
	sys = time.Duration(ru.Stime.Nano())
	return user, sys, int64(ru.Maxrss), true
}
