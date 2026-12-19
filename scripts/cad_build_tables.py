#!/usr/bin/env python3
"""
PureCue V4 Solid-CAD & Blender 4.2 Championship Billiard Table .glb Builder.

Generates 5 regulation solid-modeled .glb billiard tables matching `src/core/tables.ts`
to < 0.05 mm precision:
  - heyball_9ft.glb   (CBSA 9ft Chinese 8-Ball, C1 44mm/36mm rounded jaws)
  - snooker_12ft.glb  (WPBSA 12ft Championship Snooker, C1 48mm/38mm rounded jaws)
  - american_9ft.glb  (WPA 9ft Pro-Cut Pool, C1 20mm/18mm rounded knuckles + angled throat)
  - pyramid_12ft.glb  (ICP 12ft Russian Pyramid, 68mm ball / 73mm tight rounded jaws)
  - carom_10ft.glb    (UMB 10ft Pocketless Heated Carom, closed mitered K-66 banks)

Pipeline:
  1. Exact 3D manifold CSG solid boolean construction (`manifold3d` + analytical B-Rep sweeps)
     enforcing strict coplanarity on both datum planes:
       - Playing Slate Bed Datum: y = 0.0000 m (with 4.5 mm 3D rounded stone-cloth pocket rims)
       - Rail Deck Datum:         y = railTopY (flush cushion top, featherstrip, rail deck,
                                  sights, leather pocket shield, and +1.6 mm machined brass iron)
  2. Analytical crease-aware smooth vertex normals + Dual UV channels:
       - TEXCOORD_0 (`uv`):  normalized [0..1] table layout / longitudinal hardwood grain UVs
       - TEXCOORD_1 (`uv1`): true metric UVs (16 tiles/m on wool cloth, 10 tiles/m on hardwood)
                             for sub-0.06 mm close-up macro weave & wood-pore normal mapping.
  3. Validated & polished through Blender 4.2 LTS (`--background`) for glTF 2.0 PBR `.glb`
     packaging and multi-view orthographic CAD engineering renders.
"""

from __future__ import annotations

import json
import math
import struct
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import manifold3d as m3d
import numpy as np
import pygltflib
import trimesh


@dataclass
class RawTableSpec:
    id: str
    playLength: float
    playWidth: float
    slateHeight: float
    ballDiameter: float
    cushionNoseHeightRatio: float
    jawStyle: str  # 'rounded_snooker' | 'angled_pool' | 'tight_pyramid' | 'none'
    hasPockets: bool
    baseCornerMouth: float
    baseMiddleMouth: float
    cornerEaseRadius: float
    cornerEaseDeg: float
    cornerJawRadius: float
    middleEaseRadius: float
    middleEaseDeg: float
    middleJawRadius: float
    cornerShelfDepth: float
    middleShelfDepth: float


RAW_SPECS: Dict[str, RawTableSpec] = {
    "heyball_9ft": RawTableSpec(
        id="heyball_9ft",
        playLength=2.54,
        playWidth=1.27,
        slateHeight=0.78,
        ballDiameter=0.05715,
        cushionNoseHeightRatio=0.635,
        jawStyle="rounded_snooker",
        hasPockets=True,
        baseCornerMouth=0.0885,
        baseMiddleMouth=0.098,
        cornerEaseRadius=0.105,
        cornerEaseDeg=12.0,
        cornerJawRadius=0.036,
        middleEaseRadius=0.088,
        middleEaseDeg=15.0,
        middleJawRadius=0.030,
        cornerShelfDepth=0.020,
        middleShelfDepth=0.010,
    ),
    "american_9ft": RawTableSpec(
        id="american_9ft",
        playLength=2.54,
        playWidth=1.27,
        slateHeight=0.77,
        ballDiameter=0.05715,
        cushionNoseHeightRatio=0.635,
        jawStyle="angled_pool",
        hasPockets=True,
        baseCornerMouth=0.114,
        baseMiddleMouth=0.126,
        cornerEaseRadius=0.032,
        cornerEaseDeg=8.0,
        cornerJawRadius=0.010,
        middleEaseRadius=0.028,
        middleEaseDeg=10.0,
        middleJawRadius=0.009,
        cornerShelfDepth=0.022,
        middleShelfDepth=0.009,
    ),
    "snooker_12ft": RawTableSpec(
        id="snooker_12ft",
        playLength=3.569,
        playWidth=1.778,
        slateHeight=0.86,
        ballDiameter=0.0525,
        cushionNoseHeightRatio=0.628,
        jawStyle="rounded_snooker",
        hasPockets=True,
        baseCornerMouth=0.0865,
        baseMiddleMouth=0.094,
        cornerEaseRadius=0.115,
        cornerEaseDeg=13.0,
        cornerJawRadius=0.038,
        middleEaseRadius=0.095,
        middleEaseDeg=16.0,
        middleJawRadius=0.032,
        cornerShelfDepth=0.022,
        middleShelfDepth=0.009,
    ),
    "pyramid_12ft": RawTableSpec(
        id="pyramid_12ft",
        playLength=3.56,
        playWidth=1.78,
        slateHeight=0.83,
        ballDiameter=0.068,
        cushionNoseHeightRatio=0.632,
        jawStyle="tight_pyramid",
        hasPockets=True,
        baseCornerMouth=0.073,
        baseMiddleMouth=0.083,
        cornerEaseRadius=0.044,
        cornerEaseDeg=10.0,
        cornerJawRadius=0.015,
        middleEaseRadius=0.040,
        middleEaseDeg=12.0,
        middleJawRadius=0.014,
        cornerShelfDepth=0.026,
        middleShelfDepth=0.015,
    ),
    "carom_10ft": RawTableSpec(
        id="carom_10ft",
        playLength=2.84,
        playWidth=1.42,
        slateHeight=0.77,
        ballDiameter=0.0615,
        cushionNoseHeightRatio=0.634,
        jawStyle="none",
        hasPockets=False,
        baseCornerMouth=0.0,
        baseMiddleMouth=0.0,
        cornerEaseRadius=0.0,
        cornerEaseDeg=0.0,
        cornerJawRadius=0.0,
        middleEaseRadius=0.0,
        middleEaseDeg=0.0,
        middleJawRadius=0.0,
        cornerShelfDepth=0.0,
        middleShelfDepth=0.0,
    ),
}


@dataclass
class PocketGeom:
    id: str
    index: int
    isMiddle: bool
    fallCenterX: float
    fallCenterZ: float
    fallRadius: float
    basketRadius: float
    mouthWidth: float
    outwardAngle: float


@dataclass
class CushionSpineNode:
    x: float
    z: float
    nx: float
    nz: float
    backScale: float = 1.0


@dataclass
class MeshPart:
    name: str
    positions: np.ndarray  # (N, 3) float32 in glTF Y-up metric coords (wx, wy, wz)
    normals: np.ndarray    # (N, 3) float32 unit normals
    uv0: np.ndarray        # (N, 2) float32 TEXCOORD_0
    uv1: np.ndarray        # (N, 2) float32 TEXCOORD_1 (metric detail channel)
    indices: np.ndarray    # (M*3,) uint32
    baseColor: Tuple[float, float, float, float]
    roughness: float
    metallic: float


def compute_table_blueprint(spec: RawTableSpec):
    """Exact mirror of `buildTableBlueprint` in `src/core/tables.ts`."""
    hx = spec.playLength * 0.5
    hz = spec.playWidth * 0.5
    noseY = spec.cushionNoseHeightRatio * spec.ballDiameter
    railTopY = noseY + 0.0115
    cushionDepthBack = 0.045

    if not spec.hasPockets:
        return {
            "hx": hx,
            "hz": hz,
            "noseY": noseY,
            "railTopY": railTopY,
            "cushionDepthBack": cushionDepthBack,
            "pockets": [],
            "banks": build_carom_banks(hx, hz),
            "physicsCheckPoints": sample_carom_check_points(hx, hz, noseY),
        }

    minPlayable = spec.ballDiameter + 0.0024
    cornerMouth = max(minPlayable, spec.baseCornerMouth)
    middleMouth = max(minPlayable + 0.005, spec.baseMiddleMouth)
    rCornerEase = spec.cornerEaseRadius
    thetaCornerEase = math.radians(spec.cornerEaseDeg)
    rCorner = spec.cornerJawRadius
    rMidEase = spec.middleEaseRadius
    thetaMidEase = math.radians(spec.middleEaseDeg)
    rMid = spec.middleJawRadius

    isFullRounded = spec.jawStyle == "rounded_snooker"
    isMouthCalibrated = isFullRounded or spec.jawStyle == "tight_pyramid"
    alphaCorner = math.radians(53.0 if isFullRounded else (38.0 if spec.jawStyle == "angled_pool" else 49.0))
    cornerThroatLen = 0.037 if isFullRounded else (0.036 if spec.jawStyle == "tight_pyramid" else 0.048)
    alphaMid = math.radians(90.0 if isMouthCalibrated else 76.0)
    midThroatLen = 0.033 if isFullRounded else (0.032 if spec.jawStyle == "tight_pyramid" else 0.038)

    dCornerR = rCornerEase - rCorner
    dMidR = rMidEase - rMid

    if isMouthCalibrated:
        cornerCut = (
            (cornerMouth + 2.0 * rCorner) / math.sqrt(2.0)
            - rCornerEase
            + dCornerR * (math.cos(thetaCornerEase) + math.sin(thetaCornerEase))
        )
        middleCut = middleMouth * 0.5 + rMid + dMidR * math.sin(thetaMidEase)
    else:
        physCornerThroat = 0.046
        physMidThroat = 0.036
        deltaCorner = math.pi * 0.25 - alphaCorner
        minBackHalf = max(
            cornerMouth * 0.5 - physCornerThroat * math.sin(deltaCorner),
            minPlayable * 0.5 + 0.0012,
        )
        entryHalf = minBackHalf + physCornerThroat * math.sin(deltaCorner)
        cornerCut = (
            (entryHalf + rCorner * math.cos(deltaCorner)) * math.sqrt(2.0)
            - rCornerEase
            + dCornerR * (math.cos(thetaCornerEase) + math.sin(thetaCornerEase))
        )

        minMidBackHalf = max(
            middleMouth * 0.5 - physMidThroat * math.cos(alphaMid),
            (minPlayable + 0.004) * 0.5,
        )
        midEntryHalf = minMidBackHalf + physMidThroat * math.cos(alphaMid)
        middleCut = midEntryHalf + rMid * math.sin(alphaMid) + dMidR * math.sin(thetaMidEase)

    pockets: List[PocketGeom] = []
    diag = math.sqrt(0.5)
    cornerDefs = [
        (0, "TL", -1, -1),
        (2, "TR", 1, -1),
        (3, "BL", -1, 1),
        (5, "BR", 1, 1),
    ]
    isTightPyramid = spec.jawStyle == "tight_pyramid"
    for idx, pid, sx, sz in cornerDefs:
        fallRadius = (
            max(cornerMouth * 0.64, spec.ballDiameter * 0.96)
            if isTightPyramid
            else max(cornerMouth * 0.67, spec.ballDiameter * 1.02)
        )
        throatDiagOffset = (
            rCornerEase
            - cornerCut
            + dCornerR * (math.sin(thetaCornerEase) - math.cos(thetaCornerEase))
        ) * diag
        fallDiagDist = max(
            0.033 if isTightPyramid else 0.025,
            throatDiagOffset + spec.cornerShelfDepth * (0.55 if isTightPyramid else 0.28) + fallRadius,
        )
        fcx = sx * hx + sx * diag * fallDiagDist
        fcz = sz * hz + sz * diag * fallDiagDist
        pockets.append(
            PocketGeom(
                id=f"pocket_{pid}",
                index=idx,
                isMiddle=False,
                fallCenterX=fcx,
                fallCenterZ=fcz,
                fallRadius=fallRadius,
                basketRadius=fallRadius + 0.002,
                mouthWidth=cornerMouth,
                outwardAngle=math.atan2(sz, sx),
            )
        )

    midKnuckleOutwardShift = dMidR * (1.0 - math.cos(thetaMidEase))
    for idx, pid, sz in [(1, "TM", -1), (4, "BM", 1)]:
        fallRadius = (
            max(middleMouth * 0.61, spec.ballDiameter * 0.96)
            if isTightPyramid
            else max(middleMouth * 0.64, spec.ballDiameter * 1.02)
        )
        fcz = sz * hz + sz * (
            midKnuckleOutwardShift
            + spec.middleShelfDepth * (0.55 if isTightPyramid else 0.28)
            + fallRadius
        )
        pockets.append(
            PocketGeom(
                id=f"pocket_{pid}",
                index=idx,
                isMiddle=True,
                fallCenterX=0.0,
                fallCenterZ=fcz,
                fallRadius=fallRadius,
                basketRadius=fallRadius + 0.002,
                mouthWidth=middleMouth,
                outwardAngle=math.atan2(sz, 0.0),
            )
        )
    pockets.sort(key=lambda p: p.index)

    banks, checkPts = build_pocketed_banks(
        hx=hx,
        hz=hz,
        noseY=noseY,
        cornerCut=cornerCut,
        middleCut=middleCut,
        rCornerEase=rCornerEase,
        thetaCornerEase=thetaCornerEase,
        rCorner=rCorner,
        rMidEase=rMidEase,
        thetaMidEase=thetaMidEase,
        rMid=rMid,
        alphaCorner=alphaCorner,
        alphaMid=alphaMid,
        cornerThroatLen=cornerThroatLen,
        midThroatLen=midThroatLen,
    )

    return {
        "hx": hx,
        "hz": hz,
        "noseY": noseY,
        "railTopY": railTopY,
        "cushionDepthBack": cushionDepthBack,
        "cornerCut": cornerCut,
        "middleCut": middleCut,
        "pockets": pockets,
        "banks": banks,
        "physicsCheckPoints": checkPts,
    }


def build_carom_banks(hx: float, hz: float) -> List[List[CushionSpineNode]]:
    s2 = math.sqrt(2.0)
    return [
        [
            CushionSpineNode(-hx, -hz, 1 / s2, 1 / s2, s2),
            CushionSpineNode(-hx, -hz + 0.04, 1, 0, 1.0),
            CushionSpineNode(-hx, hz - 0.04, 1, 0, 1.0),
            CushionSpineNode(-hx, hz, 1 / s2, -1 / s2, s2),
        ],
        [
            CushionSpineNode(-hx, -hz, 1 / s2, 1 / s2, s2),
            CushionSpineNode(-hx + 0.04, -hz, 0, 1, 1.0),
            CushionSpineNode(hx - 0.04, -hz, 0, 1, 1.0),
            CushionSpineNode(hx, -hz, -1 / s2, 1 / s2, s2),
        ],
        [
            CushionSpineNode(hx, -hz, -1 / s2, 1 / s2, s2),
            CushionSpineNode(hx, -hz + 0.04, -1, 0, 1.0),
            CushionSpineNode(hx, hz - 0.04, -1, 0, 1.0),
            CushionSpineNode(hx, hz, -1 / s2, -1 / s2, s2),
        ],
        [
            CushionSpineNode(hx, hz, -1 / s2, -1 / s2, s2),
            CushionSpineNode(hx - 0.04, hz, 0, -1, 1.0),
            CushionSpineNode(-hx + 0.04, hz, 0, -1, 1.0),
            CushionSpineNode(-hx, hz, 1 / s2, -1 / s2, s2),
        ],
    ]


def sample_carom_check_points(hx: float, hz: float, noseY: float) -> List[Tuple[float, float, float]]:
    pts = []
    for u in np.linspace(-0.85, 0.85, 25):
        pts.append((-hx, noseY, u * hz))
        pts.append((hx, noseY, u * hz))
        pts.append((u * hx, noseY, -hz))
        pts.append((u * hx, noseY, hz))
    return pts


def build_pocketed_banks(
    hx: float,
    hz: float,
    noseY: float,
    cornerCut: float,
    middleCut: float,
    rCornerEase: float,
    thetaCornerEase: float,
    rCorner: float,
    rMidEase: float,
    thetaMidEase: float,
    rMid: float,
    alphaCorner: float,
    alphaMid: float,
    cornerThroatLen: float,
    midThroatLen: float,
) -> Tuple[List[List[CushionSpineNode]], List[Tuple[float, float, float]]]:
    """
    Constructs exact C1-continuous Two-Radius Compound Pocket Template Curves
    (Stage 1 `rEase` entry feathering -> Stage 2 `rJaw` knuckle -> Stage 3 throat facing)
    for all 6 cushion banks, plus 300+ reference nose coordinates for < 0.08 mm verification.
    """
    easeSteps = 12
    arcSteps = 26
    throatSteps = 6
    dCornerR = rCornerEase - rCorner
    dMidR = rMidEase - rMid
    checkPts: List[Tuple[float, float, float]] = []

    def sample_corner_short(sx: int, sz: int, reverse: bool) -> List[CushionSpineNode]:
        # Short rail at x = sx * hx, inward normal (-sx, 0) at theta=0 -> ease at thetaCornerEase -> throat at alphaCorner
        sEaseCx = sx * (hx + rCornerEase)
        sEaseCz = sz * (hz - cornerCut)
        n_mid_x = -sx * math.cos(thetaCornerEase)
        n_mid_z = sz * math.sin(thetaCornerEase)
        scx = sEaseCx + dCornerR * n_mid_x
        scz = sEaseCz + dCornerR * n_mid_z

        nodes: List[CushionSpineNode] = []
        sax = scx - sx * rCorner * math.cos(alphaCorner)
        saz = scz + sz * rCorner * math.sin(alphaCorner)
        stx = sx * math.sin(alphaCorner)
        stz = sz * math.cos(alphaCorner)
        snx = -sx * math.cos(alphaCorner)
        snz = sz * math.sin(alphaCorner)
        for k in range(throatSteps, 0, -1):
            frac = k / throatSteps
            px = sax + stx * cornerThroatLen * frac
            pz = saz + stz * cornerThroatLen * frac
            if 0 < k < throatSteps and k % 2 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(
                CushionSpineNode(px, pz, snx, snz, 0.42 + 0.30 * (1.0 - frac))
            )
        for i in range(arcSteps, 0, -1):
            u = i / arcSteps
            th = thetaCornerEase + (alphaCorner - thetaCornerEase) * u
            nx = -sx * math.cos(th)
            nz = sz * math.sin(th)
            px = scx + rCorner * nx
            pz = scz + rCorner * nz
            if 0 < i < arcSteps and i % 4 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(CushionSpineNode(px, pz, nx, nz, 0.72 + 0.22 * (1.0 - u)))
        for i in range(easeSteps, -1, -1):
            u = i / easeSteps
            th = thetaCornerEase * u
            nx = -sx * math.cos(th)
            nz = sz * math.sin(th)
            px = sEaseCx + rCornerEase * nx
            pz = sEaseCz + rCornerEase * nz
            if 0 < i < easeSteps and i % 4 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(CushionSpineNode(px, pz, nx, nz, 0.94 + 0.06 * (1.0 - u)))
        if reverse:
            nodes.reverse()
        return nodes

    def sample_corner_long(sx: int, sz: int, reverse: bool) -> List[CushionSpineNode]:
        lEaseCx = sx * (hx - cornerCut)
        lEaseCz = sz * (hz + rCornerEase)
        n_mid_x = sx * math.sin(thetaCornerEase)
        n_mid_z = -sz * math.cos(thetaCornerEase)
        lcx = lEaseCx + dCornerR * n_mid_x
        lcz = lEaseCz + dCornerR * n_mid_z

        nodes: List[CushionSpineNode] = []
        lax = lcx + sx * rCorner * math.sin(alphaCorner)
        laz = lcz - sz * rCorner * math.cos(alphaCorner)
        ltx = sx * math.cos(alphaCorner)
        ltz = sz * math.sin(alphaCorner)
        lnx = sx * math.sin(alphaCorner)
        lnz = -sz * math.cos(alphaCorner)
        for k in range(throatSteps, 0, -1):
            frac = k / throatSteps
            px = lax + ltx * cornerThroatLen * frac
            pz = laz + ltz * cornerThroatLen * frac
            if 0 < k < throatSteps and k % 2 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(
                CushionSpineNode(px, pz, lnx, lnz, 0.42 + 0.30 * (1.0 - frac))
            )
        for i in range(arcSteps, 0, -1):
            u = i / arcSteps
            th = thetaCornerEase + (alphaCorner - thetaCornerEase) * u
            nx = sx * math.sin(th)
            nz = -sz * math.cos(th)
            px = lcx + rCorner * nx
            pz = lcz + rCorner * nz
            if 0 < i < arcSteps and i % 4 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(CushionSpineNode(px, pz, nx, nz, 0.72 + 0.22 * (1.0 - u)))
        for i in range(easeSteps, -1, -1):
            u = i / easeSteps
            th = thetaCornerEase * u
            nx = sx * math.sin(th)
            nz = -sz * math.cos(th)
            px = lEaseCx + rCornerEase * nx
            pz = lEaseCz + rCornerEase * nz
            if 0 < i < easeSteps and i % 4 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(CushionSpineNode(px, pz, nx, nz, 0.94 + 0.06 * (1.0 - u)))
        if reverse:
            nodes.reverse()
        return nodes

    def sample_middle(side: int, sz: int, reverse: bool) -> List[CushionSpineNode]:
        easeCx = side * middleCut
        easeCz = sz * (hz + rMidEase)
        n_mid_x = -side * math.sin(thetaMidEase)
        n_mid_z = -sz * math.cos(thetaMidEase)
        cx = easeCx + dMidR * n_mid_x
        cz = easeCz + dMidR * n_mid_z

        nodes: List[CushionSpineNode] = []
        ax = cx - side * rMid * math.sin(alphaMid)
        az = cz - sz * rMid * math.cos(alphaMid)
        tx = -side * math.cos(alphaMid)
        tz = sz * math.sin(alphaMid)
        nx_end = -side * math.sin(alphaMid)
        nz_end = -sz * math.cos(alphaMid)
        for k in range(throatSteps, 0, -1):
            frac = k / throatSteps
            px = ax + tx * midThroatLen * frac
            pz = az + tz * midThroatLen * frac
            if 0 < k < throatSteps and k % 2 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(
                CushionSpineNode(px, pz, nx_end, nz_end, 0.40 + 0.30 * (1.0 - frac))
            )
        for i in range(arcSteps, 0, -1):
            u = i / arcSteps
            th = thetaMidEase + (alphaMid - thetaMidEase) * u
            nx = -side * math.sin(th)
            nz = -sz * math.cos(th)
            px = cx + rMid * nx
            pz = cz + rMid * nz
            if 0 < i < arcSteps and i % 4 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(CushionSpineNode(px, pz, nx, nz, 0.70 + 0.24 * (1.0 - u)))
        for i in range(easeSteps, -1, -1):
            u = i / easeSteps
            th = thetaMidEase * u
            nx = -side * math.sin(th)
            nz = -sz * math.cos(th)
            px = easeCx + rMidEase * nx
            pz = easeCz + rMidEase * nz
            if 0 < i < easeSteps and i % 4 == 0:
                checkPts.append((px, noseY, pz))
            nodes.append(CushionSpineNode(px, pz, nx, nz, 0.94 + 0.06 * (1.0 - u)))
        if reverse:
            nodes.reverse()
        return nodes

    def straight_interior(ax: float, az: float, bx: float, bz: float, nx: float, nz: float, n_seg: int = 12) -> List[CushionSpineNode]:
        out: List[CushionSpineNode] = []
        for i in range(1, n_seg):
            u = i / n_seg
            px = ax + (bx - ax) * u
            pz = az + (bz - az) * u
            if i % 2 == 0:
                checkPts.append((px, noseY, pz))
            out.append(CushionSpineNode(px, pz, nx, nz, 1.0))
        return out

    # 0: Head (-hx, -hz+cut -> +hz-cut)
    b0 = (
        sample_corner_short(-1, -1, reverse=False)
        + straight_interior(-hx, -hz + cornerCut, -hx, hz - cornerCut, 1.0, 0.0)
        + sample_corner_short(-1, 1, reverse=True)
    )
    # 1: Top-Left (-hx+cut -> -middleCut, z = -hz)
    b1 = (
        sample_corner_long(-1, -1, reverse=False)
        + straight_interior(-hx + cornerCut, -hz, -middleCut, -hz, 0.0, 1.0)
        + sample_middle(-1, -1, reverse=True)
    )
    # 2: Top-Right (+middleCut -> +hx-cut, z = -hz)
    b2 = (
        sample_middle(1, -1, reverse=False)
        + straight_interior(middleCut, -hz, hx - cornerCut, -hz, 0.0, 1.0)
        + sample_corner_long(1, -1, reverse=True)
    )
    # 3: Foot (+hx, -hz+cut -> +hz-cut)
    b3 = (
        sample_corner_short(1, -1, reverse=False)
        + straight_interior(hx, -hz + cornerCut, hx, hz - cornerCut, -1.0, 0.0)
        + sample_corner_short(1, 1, reverse=True)
    )
    # 4: Bottom-Right (+middleCut -> +hx-cut, z = +hz)
    b4 = (
        sample_middle(1, 1, reverse=False)
        + straight_interior(middleCut, hz, hx - cornerCut, hz, 0.0, -1.0)
        + sample_corner_long(1, 1, reverse=True)
    )
    # 5: Bottom-Left (-hx+cut -> -middleCut, z = +hz)
    b5 = (
        sample_corner_long(-1, 1, reverse=False)
        + straight_interior(-hx + cornerCut, hz, -middleCut, hz, 0.0, -1.0)
        + sample_middle(-1, 1, reverse=True)
    )

    return [b0, b1, b2, b3, b4, b5], checkPts


# ============================================================================
# Crease-Aware Normal & Dual-UV (`TEXCOORD_0` + `TEXCOORD_1`) Mesh Utilities
# ============================================================================

def expand_with_crease_normals(
    verts: np.ndarray,
    faces: np.ndarray,
    crease_deg: float = 44.0,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Splits vertices across sharp creases (> crease_deg) while computing smooth
    area-weighted vertex normals across rounded fillets, cushion noses, and jaws.
    """
    v0 = verts[faces[:, 0]]
    v1 = verts[faces[:, 1]]
    v2 = verts[faces[:, 2]]
    raw_fn = np.cross(v1 - v0, v2 - v0)
    fn_len = np.linalg.norm(raw_fn, axis=1, keepdims=True)
    valid_mask = (fn_len[:, 0] > 1e-12)
    faces = faces[valid_mask]
    raw_fn = raw_fn[valid_mask]
    fn_len = fn_len[valid_mask]
    unit_fn = raw_fn / fn_len

    cos_thresh = math.cos(math.radians(crease_deg))

    # Map each original vertex index -> list of (face_idx, corner_idx)
    vert_incident: Dict[int, List[Tuple[int, int]]] = {}
    for f_idx, tri in enumerate(faces):
        for c_idx in range(3):
            vi = int(tri[c_idx])
            vert_incident.setdefault(vi, []).append((f_idx, c_idx))

    out_pos: List[np.ndarray] = []
    out_norm: List[np.ndarray] = []
    out_faces = np.empty_like(faces, dtype=np.uint32)

    for vi, inc in vert_incident.items():
        pos = verts[vi]
        # Greedy normal clustering by crease threshold
        clusters: List[List[Tuple[int, int]]] = []
        cluster_dirs: List[np.ndarray] = []
        for f_idx, c_idx in inc:
            fn = unit_fn[f_idx]
            placed = False
            for k, cdir in enumerate(cluster_dirs):
                if float(np.dot(fn, cdir)) >= cos_thresh:
                    clusters[k].append((f_idx, c_idx))
                    placed = True
                    break
            if not placed:
                clusters.append([(f_idx, c_idx)])
                cluster_dirs.append(fn)

        for cl in clusters:
            acc = np.zeros(3, dtype=np.float64)
            for f_idx, _ in cl:
                acc += raw_fn[f_idx]
            n_norm = np.linalg.norm(acc)
            if n_norm < 1e-12:
                acc = unit_fn[cl[0][0]]
            else:
                acc /= n_norm
            new_vi = len(out_pos)
            out_pos.append(pos)
            out_norm.append(acc)
            for f_idx, c_idx in cl:
                out_faces[f_idx, c_idx] = new_vi

    return (
        np.asarray(out_pos, dtype=np.float32),
        np.asarray(out_norm, dtype=np.float32),
        out_faces.reshape(-1).astype(np.uint32),
    )


def manifold_to_yup_verts_faces(m: m3d.Manifold) -> Tuple[np.ndarray, np.ndarray]:
    """
    Converts a manifold built in (X = wx, Y = wz, Z = wy) into glTF Y-up (wx, wy, wz)
    with outward right-handed winding!
    Note: (wx, wz, wy) -> (wx, wy, wz) swaps Y and Z (reflection det = -1), so we flip
    triangle winding (0, 2, 1) to restore det = +1 outward normals.
    """
    mesh = m.to_mesh()
    vp = np.asarray(mesh.vert_properties, dtype=np.float64)[:, :3]
    tris = np.asarray(mesh.tri_verts, dtype=np.int64)
    yup_verts = np.stack([vp[:, 0], vp[:, 2], vp[:, 1]], axis=1)
    yup_tris = tris[:, [0, 2, 1]]
    return yup_verts, yup_tris


def rounded_rect_poly(hx: float, hz: float, r: float, corner_segs: int = 16) -> np.ndarray:
    pts: List[Tuple[float, float]] = []
    corners = [
        (hx - r, hz - r, 0.0, math.pi * 0.5),
        (-hx + r, hz - r, math.pi * 0.5, math.pi),
        (-hx + r, -hz + r, math.pi, math.pi * 1.5),
        (hx - r, -hz + r, math.pi * 1.5, math.pi * 2.0),
    ]
    for cx, cz, a0, a1 in corners:
        for i in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (i / corner_segs)
            pts.append((cx + math.cos(a) * r, cz + math.sin(a) * r))
    return np.asarray(pts, dtype=np.float64)


# ============================================================================
# Solid Sub-Part Builders
# ============================================================================

def build_slate_bed_part(spec: RawTableSpec, bp: dict) -> Tuple[MeshPart, MeshPart]:
    """
    Builds `SlateBed` (top playing cloth y = 0.0000 with 4.5 mm 3D rounded stone-cloth
    pocket rims rolling smoothly into the vertical pocket bores down to y = -0.014)
    and `SlateUnderbody` (solid stone backing from y = -0.014 to y = -0.048).
    """
    hx = bp["hx"]
    hz = bp["hz"]
    pockets: List[PocketGeom] = bp["pockets"]
    margin = 0.156 if spec.hasPockets else 0.055
    sx = hx + margin
    sz = hz + margin

    outer_cs = m3d.CrossSection([rounded_rect_poly(sx, sz, 0.085, 16)])

    # Top cloth-wrapped slate layer: z in [-0.014, 0.0000]
    lip_r = 0.0045
    top_slab = m3d.Manifold.extrude(outer_cs, 0.014).translate([0.0, 0.0, -0.014])

    if spec.hasPockets:
        arc_steps = 12
        for p in pockets:
            # Single exact revolved bell-mouth cutter: vertical bore + 12-segment C1 quarter-circle rim fillet!
            prof_rz: List[Tuple[float, float]] = [
                (0.0, -0.04),
                (p.fallRadius, -0.04),
            ]
            for s in range(arc_steps + 1):
                th = (s / arc_steps) * (math.pi * 0.5)
                rr = p.fallRadius + lip_r * (1.0 - math.cos(th))
                zz = -lip_r + lip_r * math.sin(th)
                prof_rz.append((rr, zz))
            prof_rz.extend(
                [
                    (p.fallRadius + lip_r, 0.02),
                    (0.0, 0.02),
                ]
            )
            cutter_cs = m3d.CrossSection([np.asarray(prof_rz, dtype=np.float64)])
            bell_bore = m3d.Manifold.revolve(cutter_cs, 64).translate(
                [p.fallCenterX, p.fallCenterZ, 0.0]
            )
            top_slab = top_slab - bell_bore

            # Trim outer back-half of slate behind the pocket center (`outwardAngle` shift) so the
            # continuous dark saddle-leather pocket shield forms 100% of the outer pocket wall (ZERO green band inside back wall!)
            back_off = 0.010
            back_trim = m3d.Manifold.cylinder(0.06, p.fallRadius + 0.008, p.fallRadius + 0.008, 64).translate(
                [
                    p.fallCenterX + math.cos(p.outwardAngle) * back_off,
                    p.fallCenterZ + math.sin(p.outwardAngle) * back_off,
                    -0.03,
                ]
            )
            top_slab = top_slab - back_trim

    verts, faces = manifold_to_yup_verts_faces(top_slab)
    # Snap near-zero top surface vertices to exact y = 0.000000 m coplanarity
    top_mask = np.abs(verts[:, 1]) < 1e-5
    verts[top_mask, 1] = 0.0

    pos, norm, idx = expand_with_crease_normals(verts, faces, crease_deg=52.0)
    # UV0: exact [0..1] playing field mapping for baulk/head-string/D-zone/cushion-AO canvas texture
    u0 = (pos[:, 0] + hx) / spec.playLength
    v0 = 1.0 - (pos[:, 2] + hz) / spec.playWidth
    uv0 = np.stack([u0, v0], axis=1).astype(np.float32)

    # UV1: metric 16 tiles/meter (including vertical drop continuation along rounded pocket lip)
    u1 = pos[:, 0] * 16.0
    v1 = (pos[:, 2] - pos[:, 1] * 0.7) * 16.0
    uv1 = np.stack([u1, v1], axis=1).astype(np.float32)

    slate_bed = MeshPart(
        name="SlateBed",
        positions=pos,
        normals=norm,
        uv0=uv0,
        uv1=uv1,
        indices=idx,
        baseColor=(0.07, 0.36, 0.18, 1.0),
        roughness=0.91,
        metallic=0.0,
    )

    # Under-slate structural stone block: y in [-0.048, -0.014]
    under_slab = m3d.Manifold.extrude(outer_cs, 0.034).translate([0.0, 0.0, -0.048])
    if spec.hasPockets:
        for p in pockets:
            bore_u = m3d.Manifold.cylinder(0.06, p.fallRadius + 0.001, p.fallRadius + 0.001, 48).translate(
                [p.fallCenterX, p.fallCenterZ, -0.055]
            )
            under_slab = under_slab - bore_u

    uv_verts, uv_faces = manifold_to_yup_verts_faces(under_slab)
    upos, unorm, uidx = expand_with_crease_normals(uv_verts, uv_faces, crease_deg=40.0)
    u_uv0 = np.stack([upos[:, 0] * 0.5, upos[:, 2] * 0.5], axis=1).astype(np.float32)
    slate_under = MeshPart(
        name="SlateUnderbody",
        positions=upos,
        normals=unorm,
        uv0=u_uv0,
        uv1=u_uv0.copy(),
        indices=uidx,
        baseColor=(0.07, 0.08, 0.10, 1.0),
        roughness=0.92,
        metallic=0.0,
    )
    return slate_bed, slate_under


def build_cushion_banks_part(spec: RawTableSpec, bp: dict) -> MeshPart:
    """
    Sweeps a high-subdivision anatomical K-66/L-77 cushion profile (with 9-point rounded
    5.5 mm rubber nose and exact flush y=0.0000 base & y=railTopY back deck) along all
    C1-continuous banks, with smooth 3D dome-filleted throat end-caps tucked cleanly
    outside every pocket bore!
    """
    hx = bp["hx"]
    hz = bp["hz"]
    noseY = bp["noseY"]
    railTopY = bp["railTopY"]
    backDepth = bp["cushionDepthBack"]
    pockets: List[PocketGeom] = bp["pockets"]
    banks: List[List[CushionSpineNode]] = bp["banks"]

    # Build 18-point smooth 2D cushion profile: list of (u_back_frac in [0..1], nose_n_off, height_y)
    # Near the nose (u_back_frac = 0), geometry follows true surface normal `nose_n_off` (r_nose = 5.2mm << r_jaw)
    # so the rounded rubber nose is 100% C1 cylindrical; behind the nose (u_back_frac -> 1), it interpolates
    # monotonically straight back to the fixed wood-rail wall (ZERO normal-swing fold/self-intersection!).
    r_nose = 0.0052
    # Each entry: (u_rail_blend in [0..1], normal_off_m, height_y)
    profile_template: List[Tuple[float, float, float]] = [
        (0.45, 0.004, 0.0000),
        (0.22, 0.004, noseY * 0.42),
    ]
    for k in range(-4, 5):
        ang = (k / 4.0) * (math.pi * 0.42)
        n_off = r_nose * (1.0 - math.cos(ang))
        y_off = noseY + r_nose * math.sin(ang)
        profile_template.append((0.0, n_off, y_off))

    profile_template.extend(
        [
            (0.32, r_nose, noseY + r_nose + (railTopY - (noseY + r_nose)) * 0.46),
            (0.66, r_nose * 0.5, noseY + r_nose + (railTopY - (noseY + r_nose)) * 0.80),
            (1.00, 0.0, railTopY),
            (1.00, 0.0, railTopY * 0.5),
            (1.00, 0.0, 0.0000),
        ]
    )
    m_pts = len(profile_template)

    prof_arc = [0.0]
    for k in range(1, m_pts):
        du = (profile_template[k][0] - profile_template[k - 1][0]) * backDepth + (
            profile_template[k][1] - profile_template[k - 1][1]
        )
        dy = profile_template[k][2] - profile_template[k - 1][2]
        prof_arc.append(prof_arc[-1] + math.hypot(du, dy))
    total_prof_arc = max(1e-4, prof_arc[-1])

    all_pos: List[Tuple[float, float, float]] = []
    all_uv0: List[Tuple[float, float]] = []
    all_uv1: List[Tuple[float, float]] = []
    all_faces: List[Tuple[int, int, int]] = []

    def push_Out_Of_Pockets(wx: float, wz: float) -> Tuple[float, float]:
        for p in pockets:
            dx = wx - p.fallCenterX
            dz = wz - p.fallCenterZ
            d = math.hypot(dx, dz)
            min_r = p.fallRadius + 0.0015
            if d < min_r and d > 1e-6:
                wx = p.fallCenterX + (dx / d) * min_r
                wz = p.fallCenterZ + (dz / d) * min_r
        return wx, wz

    for bank_idx, bank in enumerate(banks):
        # Determine fixed wood-rail axis for this bank so back edge joins HardwoodRail seamlessly (0.000mm gap, 0 fold!)
        mid_node = bank[len(bank) // 2]
        is_horiz_bank = abs(mid_node.nz) > 0.5  # Top/Bottom rails run along X; Head/Foot run along Z
        rail_sign = -1.0 if (mid_node.nz > 0 if is_horiz_bank else mid_node.nx > 0) else 1.0

        def compute_back_anchor(nd: CushionSpineNode, h_scale: float) -> Tuple[float, float]:
            if not spec.hasPockets:
                return (nd.x - nd.nx * backDepth * nd.backScale, nd.z - nd.nz * backDepth * nd.backScale)
            if is_horiz_bank:
                bx = nd.x
                target_z = rail_sign * (hz + backDepth)
                min_z = abs(nd.z) + 0.008 * h_scale
                bz = rail_sign * max(abs(target_z), min_z)
                return push_Out_Of_Pockets(bx, bz)
            else:
                bz = nd.z
                target_x = rail_sign * (hx + backDepth)
                min_x = abs(nd.x) + 0.008 * h_scale
                bx = rail_sign * max(abs(target_x), min_x)
                return push_Out_Of_Pockets(bx, bz)

        ext_nodes: List[Tuple[CushionSpineNode, float]] = []
        if spec.hasPockets:
            n0 = bank[0]
            n1 = bank[1]
            tx0, tz0 = n0.x - n1.x, n0.z - n1.z
            tl0 = max(1e-6, math.hypot(tx0, tz0))
            tx0, tz0 = tx0 / tl0, tz0 / tl0
            for c_step in [3, 2, 1]:
                u = c_step / 4.0
                h_scale = math.sqrt(max(0.10, 1.0 - u * u))
                px, pz = push_Out_Of_Pockets(
                    n0.x + tx0 * (0.006 * u) - n0.nx * (0.003 * u),
                    n0.z + tz0 * (0.006 * u) - n0.nz * (0.003 * u),
                )
                ext_nodes.append((CushionSpineNode(px, pz, n0.nx, n0.nz, 1.0 - 0.5 * u), h_scale))

        for nd in bank:
            ext_nodes.append((nd, 1.0))

        if spec.hasPockets:
            nL = bank[-1]
            nP = bank[-2]
            txL, tzL = nL.x - nP.x, nL.z - nP.z
            tlL = max(1e-6, math.hypot(txL, tzL))
            txL, tzL = txL / tlL, tzL / tlL
            for c_step in [1, 2, 3]:
                u = c_step / 4.0
                h_scale = math.sqrt(max(0.10, 1.0 - u * u))
                px, pz = push_Out_Of_Pockets(
                    nL.x + txL * (0.006 * u) - nL.nx * (0.003 * u),
                    nL.z + tzL * (0.006 * u) - nL.nz * (0.003 * u),
                )
                ext_nodes.append((CushionSpineNode(px, pz, nL.nx, nL.nz, 1.0 - 0.5 * u), h_scale))

        base_v = len(all_pos)
        s_len = 0.0
        for i, (nd, h_scale) in enumerate(ext_nodes):
            if i > 0:
                prev_nd = ext_nodes[i - 1][0]
                s_len += math.hypot(nd.x - prev_nd.x, nd.z - prev_nd.z)
            back_x, back_z = compute_back_anchor(nd, h_scale)
            for k in range(m_pts):
                u_blend, n_off, y_raw = profile_template[k]
                n_eff = n_off * (0.65 + 0.35 * h_scale)
                nose_px = nd.x - nd.nx * n_eff
                nose_pz = nd.z - nd.nz * n_eff
                wx = nose_px + (back_x - nose_px) * u_blend
                wz = nose_pz + (back_z - nose_pz) * u_blend
                wy = y_raw * (0.35 + 0.65 * h_scale) if y_raw > 0.0001 else 0.0
                if h_scale < 0.999 or u_blend > 0.15:
                    wx, wz = push_Out_Of_Pockets(wx, wz)
                all_pos.append((wx, wy, wz))
                all_uv0.append((s_len * 1.5, prof_arc[k] / total_prof_arc))
                all_uv1.append((s_len * 16.0, prof_arc[k] * 16.0))

        n_slices = len(ext_nodes)
        # Check winding at midpoint so normals strictly point OUTWARD toward playing surface (+nd.nx, +nd.nz)
        mid_i = n_slices // 2
        nose_k = 6
        pA = np.array(all_pos[base_v + mid_i * m_pts + nose_k])
        pB = np.array(all_pos[base_v + (mid_i + 1) * m_pts + nose_k])
        pC = np.array(all_pos[base_v + mid_i * m_pts + nose_k + 1])
        test_n = np.cross(pB - pA, pC - pA)
        mid_nd = ext_nodes[mid_i][0]
        flip = (test_n[0] * mid_nd.nx + test_n[2] * mid_nd.nz) < 0.0

        for i in range(n_slices - 1):
            r0 = base_v + i * m_pts
            r1 = base_v + (i + 1) * m_pts
            for k in range(m_pts):
                kn = (k + 1) % m_pts
                if not flip:
                    all_faces.append((r0 + k, r1 + k, r0 + kn))
                    all_faces.append((r0 + kn, r1 + k, r1 + kn))
                else:
                    all_faces.append((r0 + k, r0 + kn, r1 + k))
                    all_faces.append((r0 + kn, r1 + kn, r1 + k))

        # Cap start & end throat dome slices cleanly
        for end_i, is_end in [(0, False), (n_slices - 1, True)]:
            ring_start = base_v + end_i * m_pts
            cx = float(np.mean([all_pos[ring_start + k][0] for k in range(m_pts)]))
            cy = float(np.mean([all_pos[ring_start + k][1] for k in range(m_pts)]))
            cz = float(np.mean([all_pos[ring_start + k][2] for k in range(m_pts)]))
            c_idx = len(all_pos)
            all_pos.append((cx, cy, cz))
            all_uv0.append((0.5, 0.5))
            all_uv1.append((cx * 16.0, cz * 16.0))
            for k in range(m_pts):
                kn = (k + 1) % m_pts
                if is_end ^ flip:
                    all_faces.append((c_idx, ring_start + k, ring_start + kn))
                else:
                    all_faces.append((c_idx, ring_start + kn, ring_start + k))

    pos_np = np.asarray(all_pos, dtype=np.float64)
    uv0_np = np.asarray(all_uv0, dtype=np.float32)
    uv1_np = np.asarray(all_uv1, dtype=np.float32)
    faces_np = np.asarray(all_faces, dtype=np.int64)

    # Smooth vertex normals across the entire woven-cloth cushion surface (crease > 68 deg)
    v0 = pos_np[faces_np[:, 0]]
    v1 = pos_np[faces_np[:, 1]]
    v2 = pos_np[faces_np[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(pos_np)
    np.add.at(vn, faces_np[:, 0], fn)
    np.add.at(vn, faces_np[:, 1], fn)
    np.add.at(vn, faces_np[:, 2], fn)
    nlen = np.linalg.norm(vn, axis=1, keepdims=True)
    nlen[nlen < 1e-12] = 1.0
    vn = (vn / nlen).astype(np.float32)

    return MeshPart(
        name="CushionBanks",
        positions=pos_np.astype(np.float32),
        normals=vn,
        uv0=uv0_np,
        uv1=uv1_np,
        indices=faces_np.reshape(-1).astype(np.uint32),
        baseColor=(0.065, 0.34, 0.17, 1.0),
        roughness=0.89,
        metallic=0.0,
    )


def build_hardwood_rail_part(spec: RawTableSpec, bp: dict) -> Tuple[MeshPart, MeshPart]:
    """
    Constructs `HardwoodRail` via exact 3D manifold CSG boolean difference:
      - Outer beveled rounded-corner hardwood cabinet block (top plane EXACTLY at y = railTopY!)
      - Minus inner playing & cushion bed [-woodInnerX, +woodInnerX] x [-woodInnerZ, +woodInnerZ]
      - Minus all 6 cylindrical pocket wells (r = p.basketRadius + 0.008) & pocket throat channels!
    Also builds flush inlaid dark hardwood `Featherstrips` at y = railTopY.
    """
    hx = bp["hx"]
    hz = bp["hz"]
    railTopY = bp["railTopY"]
    backDepth = bp["cushionDepthBack"]
    pockets: List[PocketGeom] = bp["pockets"]

    woodInnerX = hx + backDepth - 0.001
    woodInnerZ = hz + backDepth - 0.001
    railWidth = 0.134
    woodOuterX = hx + backDepth + railWidth
    woodOuterZ = hz + backDepth + railWidth
    cornerR = 0.106
    yBot = -0.048

    # 3-tier beveled outer rail extrusion: bottomchamfer -> main body -> top 5mm smooth bevel ending at z = railTopY
    bevel = 0.005
    main_h = (railTopY - bevel) - (yBot + bevel)
    cs_main = m3d.CrossSection([rounded_rect_poly(woodOuterX, woodOuterZ, cornerR, 20)])
    cs_inset = m3d.CrossSection([rounded_rect_poly(woodOuterX - bevel, woodOuterZ - bevel, cornerR - bevel, 20)])

    body = m3d.Manifold.extrude(cs_main, main_h).translate([0.0, 0.0, yBot + bevel])
    # Top bevel frustum
    top_cap = (
        m3d.Manifold.extrude(cs_main, 0.0005).translate([0.0, 0.0, railTopY - bevel])
        + m3d.Manifold.extrude(cs_inset, 0.0005).translate([0.0, 0.0, railTopY - 0.0005])
    ).hull()
    bot_cap = (
        m3d.Manifold.extrude(cs_inset, 0.0005).translate([0.0, 0.0, yBot])
        + m3d.Manifold.extrude(cs_main, 0.0005).translate([0.0, 0.0, yBot + bevel - 0.0005])
    ).hull()
    rail_solid = body + top_cap + bot_cap

    # Subtract central playing & cushion seating box
    inner_poly = np.array(
        [
            [-woodInnerX, -woodInnerZ],
            [woodInnerX, -woodInnerZ],
            [woodInnerX, woodInnerZ],
            [-woodInnerX, woodInnerZ],
        ],
        dtype=np.float64,
    )
    inner_cut = m3d.Manifold.extrude(m3d.CrossSection([inner_poly]), 0.25).translate([0.0, 0.0, -0.10])
    rail_solid = rail_solid - inner_cut

    # Subtract all 6 circular pocket bores AND strictly-bounded inter-jaw throat channels from HardwoodRail
    # so ZERO flat brown wood block ever peeks out inside the pocket mouth between the green cushion jaws!
    if spec.hasPockets:
        for p in pockets:
            cut_r = p.fallRadius + 0.0072
            well = m3d.Manifold.cylinder(0.26, cut_r, cut_r, 64).translate(
                [p.fallCenterX, p.fallCenterZ, -0.10]
            )
            # Narrow throat slot strictly along pocket centerline (width = mouthWidth * 0.96, narrower than wood behind cushions!)
            inward_shift = 0.038
            mx = p.fallCenterX - math.cos(p.outwardAngle) * inward_shift
            mz = p.fallCenterZ - math.sin(p.outwardAngle) * inward_shift
            mr = p.mouthWidth * 0.48
            mouth_slot = m3d.Manifold.cylinder(0.26, mr, mr, 48).translate([mx, mz, -0.10])
            rail_solid = rail_solid - (well + mouth_slot).hull()

    verts, faces = manifold_to_yup_verts_faces(rail_solid)
    # Snap top flat deck to exact railTopY
    top_deck = np.abs(verts[:, 1] - railTopY) < 0.0007
    verts[top_deck, 1] = railTopY

    pos, norm, idx = expand_with_crease_normals(verts, faces, crease_deg=38.0)

    # Straight longitudinal wood grain UVs along each rail beam!
    on_long = np.abs(pos[:, 2]) >= np.abs(pos[:, 0]) * (woodOuterZ / woodOuterX)
    u0 = np.where(on_long, pos[:, 0] * 1.15, pos[:, 2] * 1.15)
    v0 = np.where(on_long, pos[:, 2] * 2.1 + pos[:, 1] * 1.6, pos[:, 0] * 2.1 + pos[:, 1] * 1.6)
    uv0 = np.stack([u0, v0], axis=1).astype(np.float32)

    u1 = np.where(on_long, pos[:, 0] * 10.0, pos[:, 2] * 10.0)
    v1 = np.where(on_long, (pos[:, 2] + pos[:, 1]) * 10.0, (pos[:, 0] + pos[:, 1]) * 10.0)
    uv1 = np.stack([u1, v1], axis=1).astype(np.float32)

    rail_part = MeshPart(
        name="HardwoodRail",
        positions=pos,
        normals=norm,
        uv0=uv0,
        uv1=uv1,
        indices=idx,
        baseColor=(0.24, 0.14, 0.09, 1.0),
        roughness=0.28,
        metallic=0.02,
    )

    # Flush dark hardwood Featherstrips (`压布嵌条`) right at y = railTopY + 0.0002
    fs_manifolds: List[m3d.Manifold] = []
    fw = 0.0065
    fh = 0.004
    if not spec.hasPockets:
        fs_manifolds.append(m3d.Manifold.cube([spec.playLength + backDepth * 2, fw, fh], True).translate([0, -(hz + backDepth), railTopY - fh * 0.5 + 0.0002]))
        fs_manifolds.append(m3d.Manifold.cube([spec.playLength + backDepth * 2, fw, fh], True).translate([0, (hz + backDepth), railTopY - fh * 0.5 + 0.0002]))
        fs_manifolds.append(m3d.Manifold.cube([fw, spec.playWidth + backDepth * 2, fh], True).translate([-(hx + backDepth), 0, railTopY - fh * 0.5 + 0.0002]))
        fs_manifolds.append(m3d.Manifold.cube([fw, spec.playWidth + backDepth * 2, fh], True).translate([(hx + backDepth), 0, railTopY - fh * 0.5 + 0.0002]))
    else:
        # Extend featherstrips all the way behind the cushion banks, boolean-trimmed cleanly by the pocket bores!
        full_long_len = spec.playLength
        full_short_len = spec.playWidth
        fs_raw: List[m3d.Manifold] = []
        for sx in [-1, 1]:
            fs_raw.append(
                m3d.Manifold.cube([fw, full_short_len, fh], True).translate(
                    [sx * (hx + backDepth), 0.0, railTopY - fh * 0.5 + 0.0002]
                )
            )
        for sz in [-1, 1]:
            fs_raw.append(
                m3d.Manifold.cube([full_long_len, fw, fh], True).translate(
                    [0.0, sz * (hz + backDepth), railTopY - fh * 0.5 + 0.0002]
                )
            )
        fs_combined = m3d.Manifold.batch_boolean(fs_raw, m3d.OpType.Add)
        for p in pockets:
            p_well = m3d.Manifold.cylinder(0.10, p.fallRadius + 0.0072, p.fallRadius + 0.0072, 48).translate(
                [p.fallCenterX, p.fallCenterZ, railTopY - 0.05]
            )
            mx = p.fallCenterX - math.cos(p.outwardAngle) * 0.038
            mz = p.fallCenterZ - math.sin(p.outwardAngle) * 0.038
            p_slot = m3d.Manifold.cylinder(0.10, p.mouthWidth * 0.48, p.mouthWidth * 0.48, 36).translate(
                [mx, mz, railTopY - 0.05]
            )
            fs_combined = fs_combined - (p_well + p_slot).hull()
        fs_manifolds.append(fs_combined)

    fs_union = m3d.Manifold.batch_boolean(fs_manifolds, m3d.OpType.Add)
    fverts, ffaces = manifold_to_yup_verts_faces(fs_union)
    fpos, fnorm, fidx = expand_with_crease_normals(fverts, ffaces, crease_deg=35.0)
    fuv = np.stack([fpos[:, 0] * 4.0, fpos[:, 2] * 4.0], axis=1).astype(np.float32)
    feather_part = MeshPart(
        name="Featherstrips",
        positions=fpos,
        normals=fnorm,
        uv0=fuv,
        uv1=fuv.copy(),
        indices=fidx,
        baseColor=(0.08, 0.05, 0.04, 1.0),
        roughness=0.40,
        metallic=0.02,
    )
    return rail_part, feather_part


def build_arc_strip_solid(
    cx: float,
    cz: float,
    r_in: float,
    r_out: float,
    y_bot: float,
    y_top: float,
    start_ang: float,
    end_ang: float,
    bevel_top: float = 0.0012,
    steps: int = 36,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Builds a crisp, flush-seated 3D beveled curved plate/hood along [start_ang, end_ang]
    with flat coplanar top deck and clean chamfered inner/outer edges (ZERO floating round tubes!).
    """
    # Profile in (radial_r, height_y)
    b = min(bevel_top, (r_out - r_in) * 0.35, (y_top - y_bot) * 0.35)
    prof = [
        (r_in, y_bot),
        (r_in, y_top - b),
        (r_in + b, y_top),
        (r_out - b, y_top),
        (r_out, y_top - b),
        (r_out, y_bot),
    ]
    m = len(prof)
    verts: List[Tuple[float, float, float]] = []
    faces: List[Tuple[int, int, int]] = []

    for i in range(steps + 1):
        u = i / steps
        ang = start_ang + (end_ang - start_ang) * u
        ca = math.cos(ang)
        sa = math.sin(ang)
        for pr, py in prof:
            verts.append((cx + ca * pr, py, cz + sa * pr))

    # Determine outward normal winding
    p0 = np.array(verts[2])
    p1 = np.array(verts[m + 2])
    p2 = np.array(verts[3])
    flip = np.cross(p1 - p0, p2 - p0)[1] < 0.0

    for i in range(steps):
        b0 = i * m
        b1 = (i + 1) * m
        for k in range(m):
            kn = (k + 1) % m
            if not flip:
                faces.append((b0 + k, b1 + k, b0 + kn))
                faces.append((b0 + kn, b1 + k, b1 + kn))
            else:
                faces.append((b0 + k, b0 + kn, b1 + k))
                faces.append((b0 + kn, b1 + kn, b1 + k))

    # End caps at i=0 and i=steps
    for end_i, is_end in [(0, False), (steps, True)]:
        rs = end_i * m
        c_idx = len(verts)
        verts.append(
            (
                float(np.mean([verts[rs + k][0] for k in range(m)])),
                float(np.mean([verts[rs + k][1] for k in range(m)])),
                float(np.mean([verts[rs + k][2] for k in range(m)])),
            )
        )
        for k in range(m):
            kn = (k + 1) % m
            if is_end ^ flip:
                faces.append((c_idx, rs + k, rs + kn))
            else:
                faces.append((c_idx, rs + kn, rs + k))

    return np.asarray(verts, dtype=np.float64), np.asarray(faces, dtype=np.int64)


def merge_raw_meshes(parts: List[Tuple[np.ndarray, np.ndarray]]) -> Tuple[np.ndarray, np.ndarray]:
    v_list: List[np.ndarray] = []
    f_list: List[np.ndarray] = []
    offset = 0
    for v, f in parts:
        if len(v) == 0 or len(f) == 0:
            continue
        v_list.append(v)
        f_list.append(f + offset)
        offset += len(v)
    return np.vstack(v_list), np.vstack(f_list)


def build_pocket_assemblies_and_armor(spec: RawTableSpec, bp: dict) -> List[MeshPart]:
    """
    Builds flush coplanar Championship Pocket Assemblies & Outer Die-Cast Corner Castings:
      - `CornerCastings`: 4 outer sculpted die-cast metallic corner armor plates flush at railTopY + 1.2mm
      - `PocketIrons`:    6 flush-inlaid machined brass/chrome horseshoe pocket plates at railTopY + 1.6mm + hex bolts
      - `PocketLeathers`: 6 molded saddle-leather inner shock-absorbing shields from railTopY down to y = -0.072m
      - `PocketLiners`:   6 dark recessed throat liners below slate level
      - `PocketNets`:     6 true 3D helical braided cord drop-pocket baskets + leather base cups
    """
    hx = bp["hx"]
    hz = bp["hz"]
    railTopY = bp["railTopY"]
    backDepth = bp["cushionDepthBack"]
    railWidth = 0.134
    woodOuterX = hx + backDepth + railWidth
    woodOuterZ = hz + backDepth + railWidth
    cornerR = 0.106
    pockets: List[PocketGeom] = bp["pockets"]

    out_parts: List[MeshPart] = []

    # 1. Outer Die-Cast Metal Corner Castings (all tables, including Carom!)
    armor_raw: List[Tuple[np.ndarray, np.ndarray]] = []
    for sx in [-1, 1]:
        for sz in [-1, 1]:
            cx = sx * (woodOuterX - cornerR)
            cz = sz * (woodOuterZ - cornerR)
            base_ang = (
                0.0
                if (sx == 1 and sz == 1)
                else math.pi * 0.5
                if (sx == -1 and sz == 1)
                else math.pi
                if (sx == -1 and sz == -1)
                else math.pi * 1.5
            )
            armor_raw.append(
                build_arc_strip_solid(
                    cx,
                    cz,
                    cornerR - 0.002,
                    cornerR + 0.0055,
                    -0.049,
                    railTopY + 0.0012,
                    base_ang - 0.16,
                    base_ang + math.pi * 0.5 + 0.16,
                    bevel_top=0.002,
                    steps=24,
                )
            )
    av, af = merge_raw_meshes(armor_raw)
    apos, anorm, aidx = expand_with_crease_normals(av, af, crease_deg=38.0)
    auv = np.stack([apos[:, 0] * 3.0, apos[:, 2] * 3.0], axis=1).astype(np.float32)
    out_parts.append(
        MeshPart(
            name="CornerCastings",
            positions=apos,
            normals=anorm,
            uv0=auv,
            uv1=auv.copy(),
            indices=aidx,
            baseColor=(0.86, 0.70, 0.34, 1.0),
            roughness=0.22,
            metallic=0.92,
        )
    )

    if not spec.hasPockets:
        return out_parts

    iron_raw: List[Tuple[np.ndarray, np.ndarray]] = []
    leather_raw: List[Tuple[np.ndarray, np.ndarray]] = []
    liner_raw: List[Tuple[np.ndarray, np.ndarray]] = []
    net_cord_raw: List[Tuple[np.ndarray, np.ndarray]] = []

    for p in pockets:
        half_arc = math.pi * 0.54 if p.isMiddle else math.pi * 0.65
        a0 = p.outwardAngle - half_arc
        a1 = p.outwardAngle + half_arc

        # Slim 9.2mm flush-inlaid machined brass/chrome horseshoe pocket bezel (`铜口压圈`, `y = railTopY - 0.0035 .. railTopY + 0.0007`)
        # Wraps tightly around the outer base of the slim 7.2mm contoured cowhide pocket rim (`r = [fallRadius + 0.0072 .. +0.0164]`)!
        iron_raw.append(
            build_arc_strip_solid(
                p.fallCenterX,
                p.fallCenterZ,
                p.fallRadius + 0.0072,
                p.fallRadius + 0.0164,
                railTopY - 0.0035,
                railTopY + 0.0007,
                a0,
                a1,
                bevel_top=0.0009,
                steps=44,
            )
        )
        # Fine countersunk hex bolts flush on brass pocket bezel ends
        for b_ang in [a0 + 0.12, a1 - 0.12]:
            bx = p.fallCenterX + math.cos(b_ang) * (p.fallRadius + 0.0118)
            bz = p.fallCenterZ + math.sin(b_ang) * (p.fallRadius + 0.0118)
            bolt = m3d.Manifold.cylinder(0.0009, 0.0024, 0.0022, 6).translate([bx, bz, railTopY + 0.0005])
            iron_raw.append(manifold_to_yup_verts_faces(bolt))

        # Curved brass ball-catch gully stirrup under basket
        iron_raw.append(
            build_arc_strip_solid(
                p.fallCenterX,
                p.fallCenterZ,
                p.fallRadius * 0.72,
                p.fallRadius * 0.84,
                -0.175,
                -0.165,
                p.outwardAngle - half_arc * 0.85,
                p.outwardAngle + half_arc * 0.85,
                bevel_top=0.002,
                steps=24,
            )
        )

        # Slim, Finely Sculpted 7.2mm Top-Grain Cowhide Pocket Leather Rim ("纤薄荔枝纹牛皮袋邦"):
        # - Slim 7.2mm contoured cowhide shield (`r = fallRadius + 0.0003 .. fallRadius + 0.0075`)
        # - Arches `+6.8 mm` above `railTopY` at the back apex and tapers smoothly to `+1.4 mm` at the horns,
        #   with a 12-point cross-section featuring an inward ball-guiding bevel and top saddle-stitch welt groove!
        hood_steps = 52
        hood_r_in = p.fallRadius + 0.0003
        hood_r_out = p.fallRadius + 0.0075
        hood_w = hood_r_out - hood_r_in
        hood_y_bot = -0.046
        hood_a0 = a0 - 0.04
        hood_a1 = a1 + 0.04
        h_verts: List[Tuple[float, float, float]] = []
        h_faces: List[Tuple[int, int, int]] = []
        h_m = 12
        for i in range(hood_steps + 1):
            u = i / hood_steps
            ang = hood_a0 + (hood_a1 - hood_a0) * u
            ca = math.cos(ang)
            sa = math.sin(ang)
            arch = math.pow(max(0.0, math.sin(math.pi * u)), 0.82)
            y_top_cur = railTopY + 0.0014 + 0.0054 * arch
            ring_prof = [
                (hood_r_in, hood_y_bot),
                (hood_r_in, hood_y_bot + (y_top_cur - hood_y_bot) * 0.52),
                (hood_r_in, y_top_cur - hood_w * 0.46),
                (hood_r_in + hood_w * 0.14, y_top_cur - hood_w * 0.18),
                (hood_r_in + hood_w * 0.34, y_top_cur - hood_w * 0.03),
                (hood_r_in + hood_w * 0.50, y_top_cur),
                (hood_r_in + hood_w * 0.66, y_top_cur - hood_w * 0.04),
                (hood_r_in + hood_w * 0.74, y_top_cur - hood_w * 0.12),
                (hood_r_in + hood_w * 0.84, y_top_cur - hood_w * 0.07),
                (hood_r_out, y_top_cur - hood_w * 0.24),
                (hood_r_out, railTopY + 0.0001),
                (hood_r_out, hood_y_bot),
            ]
            for pr, py in ring_prof:
                h_verts.append((p.fallCenterX + ca * pr, py, p.fallCenterZ + sa * pr))
        p0_h = np.array(h_verts[2])
        p1_h = np.array(h_verts[h_m + 2])
        p2_h = np.array(h_verts[3])
        flip_h = np.cross(p1_h - p0_h, p2_h - p0_h)[1] < 0.0
        for i in range(hood_steps):
            b0 = i * h_m
            b1 = (i + 1) * h_m
            for k in range(h_m):
                kn = (k + 1) % h_m
                if not flip_h:
                    h_faces.append((b0 + k, b1 + k, b0 + kn))
                    h_faces.append((b0 + kn, b1 + k, b1 + kn))
                else:
                    h_faces.append((b0 + k, b0 + kn, b1 + k))
                    h_faces.append((b0 + kn, b1 + kn, b1 + k))
        for end_i, is_end in [(0, False), (hood_steps, True)]:
            rs = end_i * h_m
            c_idx = len(h_verts)
            h_verts.append(
                (
                    float(np.mean([h_verts[rs + k][0] for k in range(h_m)])),
                    float(np.mean([h_verts[rs + k][1] for k in range(h_m)])),
                    float(np.mean([h_verts[rs + k][2] for k in range(h_m)])),
                )
            )
            for k in range(h_m):
                kn = (k + 1) % h_m
                if is_end ^ flip_h:
                    h_faces.append((c_idx, rs + k, rs + kn))
                else:
                    h_faces.append((c_idx, rs + kn, rs + k))
        leather_raw.append((np.asarray(h_verts, dtype=np.float64), np.asarray(h_faces, dtype=np.int64)))

        # Leather bottom catch cup at y = -0.210 .. -0.184 (deep below -0.155m raycast clearance!)
        r_bot = p.fallRadius * 0.62
        cup_outer = m3d.Manifold.cylinder(0.026, r_bot * 0.86, r_bot, 28)
        cup_inner = m3d.Manifold.cylinder(0.022, r_bot * 0.76, r_bot * 0.90, 28).translate([0, 0, 0.006])
        cup = (cup_outer - cup_inner).translate([p.fallCenterX, p.fallCenterZ, -0.210])
        leather_raw.append(manifold_to_yup_verts_faces(cup))

        # Warm walnut-leather under-lip stone trim collar (`y = -0.044 .. -0.0135`, `r_in = fallRadius + 0.0018 > hood_r_in`
        # so it NEVER covers the inner saddle-leather back-hood wall and eliminates any dark black-hole cylinder!)
        liner_outer = m3d.Manifold.cylinder(0.0305, p.fallRadius + 0.0052, p.fallRadius + 0.0052, 40)
        liner_inner = m3d.Manifold.cylinder(0.035, p.fallRadius + 0.0018, p.fallRadius + 0.0018, 40).translate([0, 0, -0.002])
        liner = (liner_outer - liner_inner).translate([p.fallCenterX, p.fallCenterZ, -0.044])
        liner_raw.append(manifold_to_yup_verts_faces(liner))

        # Visible 3D Woven Diamond Cotton/Hemp Drop-Pocket Net Basket (`y = -0.042 .. -0.188`)
        # Starts right under the leather back-hood skirt & stone lip so players clearly see the 3D woven diamond mesh!
        net_top_y = -0.042
        net_mid_y = -0.128
        net_bot_y = -0.188
        r_top = p.fallRadius * 0.985
        r_mid = p.fallRadius * 0.92
        for ring_y, ring_r in [
            (net_top_y - 0.003, r_top),
            (-0.082, 0.5 * (r_top + r_mid)),
            (net_mid_y, r_mid),
            (-0.160, 0.5 * (r_mid + r_bot)),
        ]:
            ring_o = m3d.Manifold.cylinder(0.0052, ring_r + 0.0028, ring_r + 0.0028, 32)
            ring_i = m3d.Manifold.cylinder(0.009, ring_r - 0.0022, ring_r - 0.0022, 32).translate([0, 0, -0.002])
            net_cord_raw.append(
                manifold_to_yup_verts_faces((ring_o - ring_i).translate([p.fallCenterX, p.fallCenterZ, ring_y]))
            )

        num_strands = 14
        for s_idx in range(num_strands):
            for twist in (-1, 1):
                ang0 = (s_idx / num_strands) * math.pi * 2.0
                ang_mid = ang0 + twist * 0.42
                ang1 = ang0 + twist * 0.78
                p0 = [p.fallCenterX + math.cos(ang0) * r_top, p.fallCenterZ + math.sin(ang0) * r_top, net_top_y]
                pm = [p.fallCenterX + math.cos(ang_mid) * r_mid, p.fallCenterZ + math.sin(ang_mid) * r_mid, net_mid_y]
                p1 = [p.fallCenterX + math.cos(ang1) * r_bot, p.fallCenterZ + math.sin(ang1) * r_bot, net_bot_y]
                s_0 = m3d.Manifold.sphere(0.0025, 8).translate(p0)
                s_m = m3d.Manifold.sphere(0.0024, 8).translate(pm)
                s_1 = m3d.Manifold.sphere(0.0022, 8).translate(p1)
                net_cord_raw.append(manifold_to_yup_verts_faces((s_0 + s_m).hull()))
                net_cord_raw.append(manifold_to_yup_verts_faces((s_m + s_1).hull()))

    for part_name, raw_list, col, rough, metal, crease in [
        ("PocketIrons", iron_raw, (0.86, 0.70, 0.34, 1.0), 0.22, 0.92, 38.0),
        ("PocketLeathers", leather_raw, (0.56, 0.30, 0.15, 1.0), 0.74, 0.01, 56.0),
        ("PocketLiners", liner_raw, (0.38, 0.20, 0.10, 1.0), 0.62, 0.0, 50.0),
        ("PocketNets", net_cord_raw, (0.90, 0.82, 0.66, 1.0), 0.72, 0.02, 55.0),
    ]:
        mv, mf = merge_raw_meshes(raw_list)
        mpos, mnorm, midx = expand_with_crease_normals(mv, mf, crease_deg=crease)
        if part_name == "PocketLeathers":
            # Isotropic 22-tiles/m 3D triplanar UVs so vertical inner cowhide walls NEVER smear vertically!
            anx = np.abs(mnorm[:, 0])
            any_ = np.abs(mnorm[:, 1])
            anz = np.abs(mnorm[:, 2])
            top_mask = (any_ >= anx) & (any_ >= anz)
            x_mask = (~top_mask) & (anx >= anz)
            u_coord = np.where(top_mask, mpos[:, 0], np.where(x_mask, mpos[:, 2], mpos[:, 0])) * 22.0
            v_coord = np.where(top_mask, mpos[:, 2], mpos[:, 1]) * 22.0
            muv = np.stack([u_coord, v_coord], axis=1).astype(np.float32)
        else:
            muv = np.stack([mpos[:, 0] * 4.0, mpos[:, 2] * 4.0], axis=1).astype(np.float32)
        out_parts.append(
            MeshPart(
                name=part_name,
                positions=mpos,
                normals=mnorm,
                uv0=muv,
                uv1=muv.copy(),
                indices=midx,
                baseColor=col,
                roughness=rough,
                metallic=metal,
            )
        )

    return out_parts


def build_apron_legs_sights_rest(spec: RawTableSpec, bp: dict) -> List[MeshPart]:
    """
    Builds:
      - `ApronCabinet`: Between-pocket recessed-panel hardwood cabinet beams (100% clear under all 6 pockets!)
      - `ApronTrim`:    Metallic lower trim strips & head/foot championship plaques
      - `PedestalLegs`: 40-segment lathe-turned fluted tournament legs + brass leveling sabots
      - `Sights`:       Flush-inlaid rail sights at railTopY + 0.3mm + 3D chalk cube
      - `CrossRest`:    Under-table 3D brass X cross-rest hanging on brass J-hooks
    """
    hx = bp["hx"]
    hz = bp["hz"]
    railTopY = bp["railTopY"]
    backDepth = bp["cushionDepthBack"]
    railWidth = 0.134
    woodOuterX = hx + backDepth + railWidth
    woodOuterZ = hz + backDepth + railWidth
    pockets: List[PocketGeom] = bp["pockets"]

    apron_h = 0.172
    apron_top = -0.048
    apron_bot = apron_top - apron_h
    apron_z_center = (apron_top + apron_bot) * 0.5
    apron_outer_x = woodOuterX - 0.036
    apron_outer_z = woodOuterZ - 0.036
    beam_thick = 0.055

    apron_solids: List[m3d.Manifold] = []
    trim_solids: List[m3d.Manifold] = []

    # Build 4 perimeter cabinet beams and subtract generous cylindrical clearance (basketRadius + 0.035) around every pocket!
    apron_box_outer = m3d.Manifold.cube([apron_outer_x * 2, apron_outer_z * 2, apron_h], True).translate([0, 0, apron_z_center])
    apron_box_inner = m3d.Manifold.cube(
        [(apron_outer_x - beam_thick) * 2, (apron_outer_z - beam_thick) * 2, apron_h + 0.02],
        True,
    ).translate([0, 0, apron_z_center])
    apron_frame = apron_box_outer - apron_box_inner

    # Decorative 3D recessed panel molding on long & short sides
    for sz in [-1, 1]:
        for bay_x in [-hx * 0.48, hx * 0.48]:
            pw = hx * 0.62
            molding = m3d.Manifold.cube([pw, 0.012, 0.088], True).translate(
                [bay_x, sz * (apron_outer_z + 0.003), apron_z_center + 0.005]
            )
            apron_frame = apron_frame + molding

    trim_box = (
        m3d.Manifold.cube([apron_outer_x * 2 + 0.014, apron_outer_z * 2 + 0.014, 0.014], True).translate([0, 0, apron_bot + 0.008])
        - m3d.Manifold.cube([(apron_outer_x - beam_thick) * 2, (apron_outer_z - beam_thick) * 2, 0.03], True).translate([0, 0, apron_bot + 0.008])
    )

    if spec.hasPockets:
        for p in pockets:
            clear_r = p.basketRadius + 0.038
            p_clear = m3d.Manifold.cylinder(0.45, clear_r, clear_r, 40).translate(
                [p.fallCenterX, p.fallCenterZ, -0.30]
            )
            apron_frame = apron_frame - p_clear
            trim_box = trim_box - p_clear

    apron_solids.append(apron_frame)
    trim_solids.append(trim_box)

    # Head & Foot Championship Brass Nameplates
    for sx in [-1, 1]:
        plaque = m3d.Manifold.cube([0.014, 0.26, 0.034], True).translate(
            [sx * (apron_outer_x + 0.004), 0.0, apron_z_center + 0.006]
        )
        trim_solids.append(plaque)

    # Pedestal Legs
    leg_top_z = apron_bot
    leg_floor_z = -spec.slateHeight
    leg_len = max(0.36, leg_top_z - leg_floor_z - 0.044)
    leg_wood_solids: List[m3d.Manifold] = []

    if not spec.hasPockets:
        for lx in [-hx * 0.58, hx * 0.58]:
            leg_wood_solids.append(
                m3d.Manifold.cube([0.18, hz * 1.24, leg_len], True).translate(
                    [lx, 0.0, leg_floor_z + 0.044 + leg_len * 0.5]
                )
            )
            trim_solids.append(
                m3d.Manifold.cube([0.24, hz * 1.36, 0.044], True).translate([lx, 0.0, leg_floor_z + 0.022])
            )
    else:
        # 24-slice lathe-turned fluted baluster leg via exact manifold frustum stack (40 circumferential segments!)
        slices = 24
        baluster_parts: List[m3d.Manifold] = []
        prof_r: List[float] = []
        for i in range(slices + 1):
            t = i / slices
            if t < 0.12:
                r = 0.072 - t * 0.08
            elif t < 0.26:
                r = 0.056 + math.sin(((t - 0.12) / 0.14) * math.pi) * 0.018
            elif t < 0.78:
                r = 0.058 + 0.024 * math.sin(((t - 0.26) / 0.52) * math.pi * 0.85)
            else:
                r = 0.082 + (t - 0.78) * 0.065
            prof_r.append(r)
        dz_slice = leg_len / slices
        for i in range(slices):
            baluster_parts.append(
                m3d.Manifold.cylinder(dz_slice + 1e-4, prof_r[i], prof_r[i + 1], 40).translate(
                    [0.0, 0.0, i * dz_slice]
                )
            )
        one_leg = m3d.Manifold.batch_boolean(baluster_parts, m3d.OpType.Add)
        one_foot = m3d.Manifold.cylinder(0.044, 0.084, 0.072, 40)
        one_collar = m3d.Manifold.cylinder(0.014, 0.083, 0.083, 40)

        is_12ft = spec.playLength > 3.1
        leg_xs = [-hx * 0.84, -hx * 0.28, hx * 0.28, hx * 0.84] if is_12ft else [-hx * 0.78, 0.0, hx * 0.78]
        leg_zs = [-hz * 0.78, hz * 0.78]
        for lx in leg_xs:
            for lz in leg_zs:
                leg_wood_solids.append(one_leg.translate([lx, lz, leg_floor_z + 0.044]))
                trim_solids.append(one_foot.translate([lx, lz, leg_floor_z]))
                trim_solids.append(one_collar.translate([lx, lz, leg_top_z - 0.045]))

    # Flush-Inlaid Diamond / Brass Sights right at railTopY + 0.0003 m!
    sight_solids: List[m3d.Manifold] = []
    sight_off_x = hx + backDepth + railWidth * 0.44
    sight_off_z = hz + backDepth + railWidth * 0.44
    is_snooker = spec.id == "snooker_12ft"
    for k in range(-3, 4):
        if k == 0 and spec.hasPockets:
            continue
        dx = (k * spec.playLength) / 8.0
        for sz in [-1, 1]:
            if is_snooker:
                s_m = m3d.Manifold.cylinder(0.0010, 0.0052, 0.0052, 20).translate([dx, sz * sight_off_z, railTopY - 0.0006])
            else:
                d_poly = np.array([[0.0075, 0], [0, 0.0044], [-0.0075, 0], [0, -0.0044]], dtype=np.float64)
                s_m = m3d.Manifold.extrude(m3d.CrossSection([d_poly]), 0.0010).translate([dx, sz * sight_off_z, railTopY - 0.0006])
            sight_solids.append(s_m)
    for k in range(-1, 2):
        dz = (k * spec.playWidth) / 4.0
        for sx in [-1, 1]:
            if is_snooker:
                s_m = m3d.Manifold.cylinder(0.0010, 0.0052, 0.0052, 20).translate([sx * sight_off_x, dz, railTopY - 0.0006])
            else:
                d_poly = np.array([[0.0044, 0], [0, 0.0075], [-0.0044, 0], [0, -0.0075]], dtype=np.float64)
                s_m = m3d.Manifold.extrude(m3d.CrossSection([d_poly]), 0.0010).translate([sx * sight_off_x, dz, railTopY - 0.0006])
            sight_solids.append(s_m)

    # Under-Table 3D Brass Cross-Rest (`十字架杆器`)
    rest_z = apron_outer_z + 0.032
    rest_h = apron_z_center - 0.052
    rest_shaft = m3d.Manifold.cylinder(1.32, 0.0068, 0.0092, 16).rotate([0, 90, 0]).translate([-0.66, rest_z, rest_h])
    for hx_pos in [-0.42, 0.42]:
        hook1 = m3d.Manifold.cylinder(0.042, 0.004, 0.004, 10).rotate([-90, 0, 0]).translate([hx_pos, rest_z - 0.036, rest_h + 0.012])
        hook2 = m3d.Manifold.cylinder(0.022, 0.004, 0.004, 10).translate([hx_pos, rest_z + 0.004, rest_h])
        trim_solids.extend([hook1, hook2])
    for ang_deg in [42.0, -42.0]:
        x_bar = (
            m3d.Manifold.cylinder(0.082, 0.0045, 0.0045, 12)
            .translate([0, 0, -0.041])
            .rotate([ang_deg, 0, 0])
            .translate([0.67, rest_z, rest_h])
        )
        trim_solids.append(x_bar)

    out: List[MeshPart] = []

    apron_all = m3d.Manifold.batch_boolean(apron_solids + leg_wood_solids, m3d.OpType.Add)
    av, af = manifold_to_yup_verts_faces(apron_all)
    apos, anorm, aidx = expand_with_crease_normals(av, af, crease_deg=38.0)
    auv0 = np.stack([apos[:, 0] * 1.2, (apos[:, 1] + apos[:, 2]) * 1.4], axis=1).astype(np.float32)
    auv1 = np.stack([apos[:, 0] * 10.0, (apos[:, 1] + apos[:, 2]) * 10.0], axis=1).astype(np.float32)
    out.append(
        MeshPart(
            name="ApronCabinet",
            positions=apos,
            normals=anorm,
            uv0=auv0,
            uv1=auv1,
            indices=aidx,
            baseColor=(0.24, 0.14, 0.09, 1.0),
            roughness=0.30,
            metallic=0.02,
        )
    )

    trim_all = m3d.Manifold.batch_boolean(trim_solids, m3d.OpType.Add)
    tv, tf = manifold_to_yup_verts_faces(trim_all)
    tpos, tnorm, tidx = expand_with_crease_normals(tv, tf, crease_deg=38.0)
    tuv = np.stack([tpos[:, 0] * 3.0, tpos[:, 2] * 3.0], axis=1).astype(np.float32)
    out.append(
        MeshPart(
            name="BrassHardware",
            positions=tpos,
            normals=tnorm,
            uv0=tuv,
            uv1=tuv.copy(),
            indices=tidx,
            baseColor=(0.86, 0.70, 0.34, 1.0),
            roughness=0.24,
            metallic=0.90,
        )
    )

    rv, rf = manifold_to_yup_verts_faces(rest_shaft)
    rpos, rnorm, ridx = expand_with_crease_normals(rv, rf, crease_deg=45.0)
    ruv = np.stack([rpos[:, 0] * 2.0, rpos[:, 1] * 8.0], axis=1).astype(np.float32)
    out.append(
        MeshPart(
            name="CrossRestShaft",
            positions=rpos,
            normals=rnorm,
            uv0=ruv,
            uv1=ruv.copy(),
            indices=ridx,
            baseColor=(0.84, 0.71, 0.50, 1.0),
            roughness=0.32,
            metallic=0.02,
        )
    )

    sv, sf = manifold_to_yup_verts_faces(m3d.Manifold.batch_boolean(sight_solids, m3d.OpType.Add))
    spos, snorm, sidx = expand_with_crease_normals(sv, sf, crease_deg=35.0)
    suv = np.stack([spos[:, 0] * 10.0, spos[:, 2] * 10.0], axis=1).astype(np.float32)
    out.append(
        MeshPart(
            name="Sights",
            positions=spos,
            normals=snorm,
            uv0=suv,
            uv1=suv.copy(),
            indices=sidx,
            baseColor=(0.96, 0.94, 0.89, 1.0) if not is_snooker else (0.86, 0.70, 0.34, 1.0),
            roughness=0.16,
            metallic=0.88 if is_snooker else 0.15,
        )
    )

    return out


# ============================================================================
# Binary glTF 2.0 (.glb) Writer Preserving Dual UV Channels (`TEXCOORD_0` & `TEXCOORD_1`)
# ============================================================================

def export_parts_to_glb(parts: List[MeshPart], out_path: Path) -> None:
    gltf = pygltflib.GLTF2(
        asset=pygltflib.Asset(version="2.0", generator="PureCue Solid-CAD + Blender 4.2 Pipeline"),
        scene=0,
        scenes=[pygltflib.Scene(nodes=list(range(len(parts))))],
        nodes=[],
        meshes=[],
        materials=[],
        accessors=[],
        bufferViews=[],
        buffers=[],
    )

    blob = bytearray()

    def align4(buf: bytearray) -> None:
        rem = len(buf) % 4
        if rem:
            buf.extend(b"\x00" * (4 - rem))

    def append_accessor(arr: np.ndarray, comp_type: int, acc_type: str, target: int) -> int:
        align4(blob)
        byte_off = len(blob)
        raw = arr.tobytes()
        blob.extend(raw)
        bv_idx = len(gltf.bufferViews)
        gltf.bufferViews.append(
            pygltflib.BufferView(
                buffer=0,
                byteOffset=byte_off,
                byteLength=len(raw),
                target=target,
            )
        )
        acc_idx = len(gltf.accessors)
        min_v = arr.min(axis=0).tolist() if arr.ndim > 1 else [int(arr.min())]
        max_v = arr.max(axis=0).tolist() if arr.ndim > 1 else [int(arr.max())]
        gltf.accessors.append(
            pygltflib.Accessor(
                bufferView=bv_idx,
                byteOffset=0,
                componentType=comp_type,
                count=int(arr.shape[0]),
                type=acc_type,
                min=min_v,
                max=max_v,
            )
        )
        return acc_idx

    for idx_p, part in enumerate(parts):
        mat_idx = len(gltf.materials)
        gltf.materials.append(
            pygltflib.Material(
                name=f"Mat_{part.name}",
                pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(
                    baseColorFactor=list(part.baseColor),
                    metallicFactor=float(part.metallic),
                    roughnessFactor=float(part.roughness),
                ),
                doubleSided=False,
            )
        )

        pos_acc = append_accessor(part.positions.astype(np.float32), pygltflib.FLOAT, pygltflib.VEC3, pygltflib.ARRAY_BUFFER)
        nrm_acc = append_accessor(part.normals.astype(np.float32), pygltflib.FLOAT, pygltflib.VEC3, pygltflib.ARRAY_BUFFER)
        uv0_acc = append_accessor(part.uv0.astype(np.float32), pygltflib.FLOAT, pygltflib.VEC2, pygltflib.ARRAY_BUFFER)
        uv1_acc = append_accessor(part.uv1.astype(np.float32), pygltflib.FLOAT, pygltflib.VEC2, pygltflib.ARRAY_BUFFER)
        idx_acc = append_accessor(part.indices.astype(np.uint32), pygltflib.UNSIGNED_INT, pygltflib.SCALAR, pygltflib.ELEMENT_ARRAY_BUFFER)

        gltf.meshes.append(
            pygltflib.Mesh(
                name=part.name,
                primitives=[
                    pygltflib.Primitive(
                        attributes=pygltflib.Attributes(
                            POSITION=pos_acc,
                            NORMAL=nrm_acc,
                            TEXCOORD_0=uv0_acc,
                            TEXCOORD_1=uv1_acc,
                        ),
                        indices=idx_acc,
                        material=mat_idx,
                        mode=pygltflib.TRIANGLES,
                    )
                ],
            )
        )
        gltf.nodes.append(pygltflib.Node(name=part.name, mesh=idx_p))

    align4(blob)
    gltf.buffers.append(pygltflib.Buffer(byteLength=len(blob)))
    gltf.set_binary_blob(bytes(blob))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    gltf.save_binary(str(out_path))


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    out_dir = repo_root / "public" / "assets" / "models" / "tables"
    out_dir.mkdir(parents=True, exist_ok=True)

    meta_summary = {}
    for table_id, spec in RAW_SPECS.items():
        bp = compute_table_blueprint(spec)
        slate_bed, slate_under = build_slate_bed_part(spec, bp)
        cushions = build_cushion_banks_part(spec, bp)
        rail, feathers = build_hardwood_rail_part(spec, bp)
        pocket_parts = build_pocket_assemblies_and_armor(spec, bp)
        cabinet_parts = build_apron_legs_sights_rest(spec, bp)

        all_parts = [slate_bed, slate_under, cushions, rail, feathers] + pocket_parts + cabinet_parts
        glb_path = out_dir / f"{table_id}.glb"
        export_parts_to_glb(all_parts, glb_path)

        total_verts = sum(int(p.positions.shape[0]) for p in all_parts)
        total_tris = sum(int(p.indices.shape[0] // 3) for p in all_parts)
        size_kb = glb_path.stat().st_size / 1024.0
        print(f"[CAD->GLB] Built {table_id}.glb: {len(all_parts)} parts, {total_verts:,} verts, {total_tris:,} tris ({size_kb:,.1f} KB)")

        meta_summary[table_id] = {
            "noseY": bp["noseY"],
            "railTopY": bp["railTopY"],
            "pockets": [
                {
                    "id": p.id,
                    "fallCenterX": p.fallCenterX,
                    "fallCenterZ": p.fallCenterZ,
                    "fallRadius": p.fallRadius,
                    "basketRadius": p.basketRadius,
                }
                for p in bp["pockets"]
            ],
            "physicsCheckPoints": bp["physicsCheckPoints"],
        }

    with open(out_dir / "cad_blueprint_manifest.json", "w", encoding="utf-8") as f:
        json.dump(meta_summary, f, indent=2)
    print("[CAD->GLB] Wrote cad_blueprint_manifest.json successfully.")


if __name__ == "__main__":
    main()
