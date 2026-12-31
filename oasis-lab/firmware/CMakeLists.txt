cmake_minimum_required(VERSION 3.16)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
if(DEFINED ENV{OASIS_MATTER})         # tools/get_matter.py
    set(EXTRA_COMPONENT_DIRS $ENV{OASIS_MATTER})
    # Matter brings components of its own. Each kind of build has its own list of exact versions; both are in git.
    idf_build_set_property(DEPENDENCIES_LOCK dependencies.matter.lock)
endif()
project(oasis)
if(DEFINED ENV{OASIS_MATTER})
    idf_component_get_property(m espressif__esp_matter COMPONENT_LIB)
    target_compile_definitions(${m} PRIVATE "CHIP_DEVICE_CONFIG_DEVICE_VENDOR_NAME=\"Home made\"" "CHIP_DEVICE_CONFIG_DEVICE_PRODUCT_NAME=\"Sand table\"")
endif()
