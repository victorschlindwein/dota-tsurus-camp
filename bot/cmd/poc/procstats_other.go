//go:build !unix

package main

import "time"

func cpuTimes() (user, sys time.Duration, maxRSSKiB int64, ok bool) { return 0, 0, 0, false }
