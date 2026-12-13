"""入口。直接 python main.py <子命令>。"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ddz.cli import main

if __name__ == "__main__":
    main()
