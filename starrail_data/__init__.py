# -*- coding: utf-8 -*-
"""starrail_data —— StarRailHub 轻量化运行时定位包。

历史遗留的 Python 养成材料计算 SDK 与内置 data.json 副本已随架构拆分彻底剥离，
本包仅保留轻量级跨模块路径定位与三层数据包状态检测模块 ``hub``。
"""
from . import hub

__version__ = "1.5.1"
__all__ = ["__version__", "hub"]
